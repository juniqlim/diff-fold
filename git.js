import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, lstatSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { newestFirst, readShared } from './shared.js';

export function openRepo(dir) {
  const run = (cwd, args, { env = process.env, input = '' } = {}) => execFileSync('git', ['-C', cwd, ...args], { env, input, encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['pipe', 'pipe', 'pipe'] });
  const root = run(dir, ['rev-parse', '--show-toplevel']).replace(/\n$/, '');
  const git = (...args) => run(root, args);
  const attempt = (...args) => {
    try {
      return git(...args).trim();
    } catch {
      return null;
    }
  };
  const commit = (name) => attempt('rev-parse', '--verify', '--quiet', '--end-of-options', `${name}^{commit}`);
  const empty = () => git('hash-object', '-t', 'tree', '/dev/null').trim();

  // base가 work:로 시작하면 설명과 함께 보관한 지난 작업이다
  const workId = (base) => /^work:([0-9a-f]+)$/.exec(base)?.[1];
  // commit:으로 시작하면 그 커밋 하나의 변경만 본다
  const single = (base) => /^commit:(.+)$/.exec(base)?.[1];

  // read:로 시작하면 비교하지 않고 파일 하나를 통째로 본다. 저장소 밖과 .git은 내주지 않는다
  const reading = (base) => /^read:(.+)$/s.exec(base)?.[1];
  function readable(name) {
    const path = relative(root, resolve(root, name));
    const full = join(root, path);
    const inside = (p) => p !== '' && !isAbsolute(p) && !/^(\.\.|\.git)(\/|$)/.test(p);
    const stat = inside(path) && lstatSync(full, { throwIfNoEntry: false });
    if (!stat || !(stat.isFile() || stat.isSymbolicLink()) || !inside(relative(realpathSync(root), join(realpathSync(dirname(full)), basename(full))))) {
      throw new Error(`No such file in this repository: ${name}`);
    }
    return path;
  }

  // 비교의 이전 쪽. base가 비면 마지막 커밋, 아니면 그 커밋의 바로 앞
  function from(base) {
    if (workId(base)) return tree(base, 'before');
    if (!base) return commit('HEAD') ?? empty();
    return commit(`${known(single(base) ?? base)}^`) ?? empty();
  }

  function known(name) {
    const id = commit(name);
    if (!id) throw new Error(`Unknown commit: ${name}`);
    return id;
  }

  // 비교의 이후 쪽. null이면 지금 폴더다
  function to(base) {
    if (workId(base)) return tree(base, 'after');
    return single(base) ? known(single(base)) : null;
  }

  function tree(base, side) {
    const kept = attempt('rev-parse', '--verify', '--quiet', `refs/diff-fold/${workId(base)}/${side}`);
    if (kept) return kept;
    // 받은 설명에는 코드가 없으니 커밋에서 찾는다
    const work = shared().find((w) => w.id === workId(base));
    if (!work) throw new Error(`Unknown work: ${base}`);
    const id = attempt('rev-parse', '--verify', '--quiet', `${side === 'before' ? work.from : work.to}^{tree}`);
    if (!id) throw new Error('The commits of this work are not here. Run git fetch');
    return id;
  }

  function files(base) {
    if (reading(base)) return [{ path: readable(reading(base)), status: 'A' }]; // 모두 새 줄로 치면 빠짐없이 보인다
    const end = to(base);
    const words = git('diff', '--name-status', '--no-ext-diff', '-z', '-M', from(base), ...(end ? [end] : []), '--').split('\0');
    const list = [];
    for (let i = 0; i + 1 < words.length;) {
      const status = words[i++][0];
      const old = status === 'R' || status === 'C' ? words[i++] : undefined;
      list.push({ path: words[i++], status, ...(old && { old }) });
    }
    if (!end) {
      for (const path of git('ls-files', '--others', '--exclude-standard', '-z').split('\0').filter(Boolean)) {
        list.push({ path, status: 'A' });
      }
    }
    return list.sort((a, b) => (a.path < b.path ? -1 : 1));
  }

  function current(path) {
    const full = join(root, path);
    const stat = lstatSync(full, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink()) return readlinkSync(full); // git처럼 링크가 가리키는 주소만 본다
    return stat?.isFile() ? readFileSync(full, 'utf8') : '';
  }

  // 설명은 .git 안에 두어 변경이나 커밋에 섞이지 않게 하고, 워크트리를 지워도 남게 함께 쓰는 곳에 둔다
  const worksFile = join(resolve(root, git('rev-parse', '--git-common-dir').replace(/\n$/, '')), 'diff-fold.json');

  function readNote(id, text) {
    try {
      return readShared({ ...JSON.parse(text), id });
    } catch {
      return null;
    }
  }

  const read = new Map(); // 받은 설명의 내용. 해시가 같으면 다시 읽지 않는다
  function shared() {
    return git('for-each-ref', '--format=%(refname) %(objectname)', 'refs/diff-fold/*/note').split('\n').filter(Boolean).map((line) => {
      const [ref, hash] = line.split(' ');
      const id = /^refs\/diff-fold\/([0-9a-f]+)\/note$/.exec(ref)?.[1];
      if (id && !read.has(hash)) read.set(hash, readNote(id, attempt('cat-file', 'blob', hash)));
      return id ? read.get(hash) : null;
    }).filter(Boolean);
  }

  // 설명을 단 작업들. 최근 것이 먼저다
  function works() {
    const own = ownWorks();
    const ids = new Set(own.map((w) => w.id));
    return newestFirst([...own, ...shared().filter((w) => !ids.has(w.id))]);
  }

  function ownWorks() {
    try {
      return JSON.parse(readFileSync(worksFile, 'utf8')).works;
    } catch (e) {
      if (e.code === 'ENOENT') return [];
      throw e;
    }
  }

  // 지금 폴더의 내용을 git tree로 만든다. 쓰던 스테이징은 건드리지 않는다
  function snapshot() {
    const dir = mkdtempSync(join(tmpdir(), 'diff-fold-index-'));
    try {
      const index = join(dir, 'index');
      const using = resolve(root, git('rev-parse', '--git-path', 'index').replace(/\n$/, ''));
      if (existsSync(using)) {
        copyFileSync(using, index);
        // git은 색인보다 늦게 바뀐 파일만 다시 읽는다. 복사한 시각이 남으면 방금 바뀐 파일을 놓친다
        const { atimeMs, mtimeMs } = statSync(using);
        utimesSync(index, atimeMs / 1000, mtimeMs / 1000);
      }
      const env = { ...process.env, GIT_INDEX_FILE: index };
      run(root, ['add', '-A'], { env });
      return run(root, ['write-tree'], { env }).trim();
    } finally {
      rmSync(dir, { recursive: true });
    }
  }

  // 같은 곳에서 시작한 작업을 다시 저장하면 바꾸고, 아니면 쌓는다
  function saveWork(base, { summary, files }) {
    if (workId(base)) throw new Error('Cannot change a saved work');
    if (reading(base)) throw new Error('Cannot explain a file that is only read');
    const start = from(base);
    const end = to(base);
    const list = ownWorks();
    const old = list.find((w) => w.from === start && w.root === root);
    const id = old?.id ?? randomBytes(6).toString('hex');
    // ref로 붙들어 두어야 리베이스나 git gc 뒤에도 당시 코드가 남는다
    git('update-ref', `refs/diff-fold/${id}/before`, git('rev-parse', `${start}^{tree}`).trim());
    git('update-ref', `refs/diff-fold/${id}/after`, end ? git('rev-parse', `${end}^{tree}`).trim() : snapshot());
    const at = end ? git('log', '-1', '--format=%cI', end).trim() : new Date().toISOString();
    const work = { id, at, root, from: start, ...(end && { to: end }), summary, files };
    writeFileSync(`${worksFile}.tmp`, JSON.stringify({ works: [work, ...list.filter((w) => w !== old)] }, null, 2));
    renameSync(`${worksFile}.tmp`, worksFile);
  }

  // 작업이 담긴 커밋. 설명을 단 파일이 당시와 모두 같아진 첫 커밋이다
  function committed(work) {
    if (work.to) return work.to;
    const base = `work:${work.id}`;
    const noted = Object.keys(work.files);
    const paths = noted.length ? noted : files(base).map((f) => f.path);
    const at = (id) => git('ls-tree', '-r', '-z', '--full-tree', id, '--', ...paths);
    const wanted = at(tree(base, 'after'));
    const range = commit(work.from) ? `${work.from}..HEAD` : 'HEAD';
    const found = (commit('HEAD') ? git('rev-list', '--reverse', range) : '').split('\n').filter(Boolean).find((id) => at(id) === wanted);
    if (!found) throw new Error(`Commit this work first, or save its notes again: ${work.summary.split('\n')[0]}`);
    return found;
  }

  const write = (value) => run(root, ['hash-object', '-w', '--stdin'], { input: JSON.stringify(value) }).trim();

  // 웹에서는 설명마다 따로 읽으면 GitHub의 조회 제한에 걸리니 커밋 하나에 묶는다
  function bundle(list) {
    const files = run(root, ['mktree'], { input: `100644 blob ${write(list)}\tworks.json\n` }).trim();
    const who = { NAME: 'diff-fold', EMAIL: 'diff-fold@localhost' };
    const env = { ...process.env, ...Object.fromEntries(Object.entries(who).flatMap(([k, v]) => [[`GIT_AUTHOR_${k}`, v], [`GIT_COMMITTER_${k}`, v]])) };
    return run(root, ['commit-tree', files, '-m', 'diff-fold notes'], { env }).trim();
  }

  // 코드는 올리지 않고, 이미 원격에 있는 커밋의 번호와 설명만 올린다
  function share(ids) {
    const list = ownWorks();
    const chosen = ids ? ids.map((id) => list.find((w) => w.id === id)) : list;
    if (!chosen.length || chosen.includes(undefined)) throw new Error('No such work');
    const notes = chosen.map((work) => {
      const { id, at, summary, from: start, files: texts } = work;
      const end = committed(work);
      if (!git('for-each-ref', '--contains', end, '--format=%(refname)', 'refs/remotes/origin').trim()) {
        throw new Error(`Push ${end.slice(0, 7)} first: ${summary.split('\n')[0]}`);
      }
      const note = { at, summary, from: start, to: end, files: texts };
      return { id, note: { id, ...note }, ref: `refs/diff-fold/${id}/note`, hash: write(note) };
    });
    fetchNotes(); // 다른 곳에서 올린 것까지 묶는다
    const all = new Map([...shared(), ...notes.map(({ note }) => note)].map((w) => [w.id, w]));
    git('push', 'origin', ...notes.map(({ ref, hash }) => `+${hash}:${ref}`), `+${bundle([...all.values()])}:refs/diff-fold/all`);
    for (const { ref, hash } of notes) git('update-ref', ref, hash);
    return notes.map(({ id }) => id);
  }

  const fetchNotes = () => git('fetch', 'origin', '+refs/diff-fold/*/note:refs/diff-fold/*/note');
  function fetch() {
    git('fetch', 'origin');
    fetchNotes();
  }

  return {
    root,
    name: basename(root),
    works,
    ownWorks,
    saveWork,
    share,
    fetch,
    // 이 비교에 맞는 설명. 더 앞에서부터 보면 다른 작업이 섞이므로 시작이 같을 때만 맞다
    workFor(base) {
      if (reading(base)) return undefined;
      const id = workId(base);
      if (id) return works().find((w) => w.id === id);
      const start = from(base);
      return works().find((w) => w.from === start && (w.root ?? root) === root);
    },
    files,
    commits: () => (commit('HEAD') ? git('log', '-50', '--format=%h%x09%s') : '').split('\n').filter(Boolean).map((line) => {
      const [id, ...subject] = line.split('\t');
      return { id, subject: subject.join('\t') };
    }),
    contents(base, path) {
      const file = files(base).find((f) => f.path === path);
      if (!file) throw new Error(`Not a changed file: ${path}`);
      const before = file.status === 'A' ? '' : attemptShow(`${from(base)}:${file.old ?? path}`);
      if (file.status === 'D') return { before, after: '' };
      const end = to(base);
      return { before, after: end ? attemptShow(`${end}:${path}`) : current(path) };
    },
  };

  function attemptShow(name) {
    try {
      return git('show', '--end-of-options', name);
    } catch {
      return ''; // 서브모듈처럼 내용이 없는 것
    }
  }
}
