import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, readlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export function openRepo(dir) {
  const run = (cwd, args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'] });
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

  // 비교의 이전 쪽. base가 비면 마지막 커밋, 아니면 그 커밋의 바로 앞
  function from(base) {
    if (!base) return commit('HEAD') ?? empty();
    const id = commit(base);
    if (!id) throw new Error(`Unknown commit: ${base}`);
    return commit(`${id}^`) ?? empty();
  }

  function files(base) {
    const words = git('diff', '--name-status', '--no-ext-diff', '-z', '-M', from(base), '--').split('\0');
    const list = [];
    for (let i = 0; i + 1 < words.length;) {
      const status = words[i++][0];
      const old = status === 'R' || status === 'C' ? words[i++] : undefined;
      list.push({ path: words[i++], status, ...(old && { old }) });
    }
    for (const path of git('ls-files', '--others', '--exclude-standard', '-z').split('\0').filter(Boolean)) {
      list.push({ path, status: 'A' });
    }
    return list.sort((a, b) => (a.path < b.path ? -1 : 1));
  }

  function current(path) {
    const full = join(root, path);
    const stat = lstatSync(full, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink()) return readlinkSync(full); // git처럼 링크가 가리키는 주소만 본다
    return stat?.isFile() ? readFileSync(full, 'utf8') : '';
  }

  // .git 안에 두면 변경이나 커밋에 섞이지 않는다
  const notesFile = resolve(root, git('rev-parse', '--git-path', 'diff-fold.json').replace(/\n$/, ''));

  return {
    root,
    from,
    notes() {
      try {
        return JSON.parse(readFileSync(notesFile, 'utf8'));
      } catch (e) {
        if (e.code === 'ENOENT') return {};
        throw e;
      }
    },
    saveNotes: (notes) => writeFileSync(notesFile, JSON.stringify(notes, null, 2)),
    files,
    commits: () => (commit('HEAD') ? git('log', '-50', '--format=%h%x09%s') : '').split('\n').filter(Boolean).map((line) => {
      const [id, ...subject] = line.split('\t');
      return { id, subject: subject.join('\t') };
    }),
    contents(base, path) {
      const file = files(base).find((f) => f.path === path);
      if (!file) throw new Error(`Not a changed file: ${path}`);
      const before = file.status === 'A' ? '' : attemptShow(`${from(base)}:${file.old ?? path}`);
      return { before, after: file.status === 'D' ? '' : current(path) };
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
