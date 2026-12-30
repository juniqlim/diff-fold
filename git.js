import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, lstatSync, mkdtempSync, readFileSync, readlinkSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export function openRepo(dir) {
  const run = (cwd, args, env = process.env) => execFileSync('git', ['-C', cwd, ...args], { env, encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'] });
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
    const id = attempt('rev-parse', '--verify', '--quiet', `refs/diff-fold/${workId(base)}/${side}`);
    if (!id) throw new Error(`Unknown work: ${base}`);
    return id;
  }

  function files(base) {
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

  // 설명을 단 작업들. 최근 것이 먼저다
  function works() {
    try {
      return JSON.parse(readFileSync(worksFile, 'utf8')).works.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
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
      if (existsSync(using)) copyFileSync(using, index);
      const env = { ...process.env, GIT_INDEX_FILE: index };
      run(root, ['add', '-A'], env);
      return run(root, ['write-tree'], env).trim();
    } finally {
      rmSync(dir, { recursive: true });
    }
  }

  // 같은 곳에서 시작한 작업을 다시 저장하면 바꾸고, 아니면 쌓는다
  function saveWork(base, { summary, files }) {
    if (workId(base)) throw new Error('Cannot change a saved work');
    const start = from(base);
    const end = to(base);
    const list = works();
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

  return {
    root,
    works,
    saveWork,
    // 이 비교에 맞는 설명. 더 앞에서부터 보면 다른 작업이 섞이므로 시작이 같을 때만 맞다
    workFor(base) {
      const id = workId(base);
      if (id) return works().find((w) => w.id === id);
      const start = from(base);
      return works().find((w) => w.from === start && w.root === root);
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
