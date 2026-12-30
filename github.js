import { newestFirst, readShared } from './shared.js';

const EMPTY = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'; // git의 빈 tree. 첫 커밋의 이전 쪽이다
const statuses = { added: 'A', removed: 'D', renamed: 'R', copied: 'C' };
const byPath = (list) => list.sort((a, b) => (a.path < b.path ? -1 : 1));

// 공개 GitHub 저장소를 로그인 없이 읽는다. git.js의 openRepo와 같은 질문에 답한다
export function openGithub(name, fetch = (url) => globalThis.fetch(url)) {
  if (!/^[\w-][\w.-]*\/[\w.-]+$/.test(name)) throw new Error('Expected owner/repo');

  const asked = new Map(); // 조회 횟수가 제한되니 같은 것은 한 번만 묻는다
  function once(url, read) {
    if (!asked.has(url)) {
      const answer = (async () => {
        const res = await fetch(url);
        if (res.status === 404) return null;
        if (res.headers.get('x-ratelimit-remaining') === '0' && !res.ok) {
          const reset = new Date(res.headers.get('x-ratelimit-reset') * 1000).toLocaleTimeString();
          throw new Error(`GitHub's limit for visitors is reached. Try again after ${reset}`);
        }
        if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
        return read(res);
      })();
      asked.set(url, answer);
      answer.catch(() => asked.delete(url));
    }
    return asked.get(url);
  }
  const api = (path) => once(`https://api.github.com/repos/${name}/${path}`, (res) => res.json());
  // 이쪽은 횟수 제한이 없다
  const raw = async (id, path) => await once(`https://raw.githubusercontent.com/${name}/${id}/${path.split('/').map(encodeURIComponent).join('/')}`, (res) => res.text()) ?? '';

  async function log() {
    const list = await api('commits?per_page=50');
    if (!list) throw new Error(`Not a public repository: ${name}`);
    return list;
  }

  async function works() {
    const ref = await api('git/ref/diff-fold/all');
    if (!ref) return [];
    const list = JSON.parse(await raw(ref.object.sha, 'works.json') || '[]');
    return newestFirst((Array.isArray(list) ? list : []).map(readShared).filter(Boolean));
  }

  async function range(base) {
    const [, kind, id] = /^(work|commit):([0-9a-f]+)$/.exec(base) ?? [];
    if (kind === 'work') {
      const work = (await works()).find((w) => w.id === id);
      if (!work) throw new Error(`Unknown work: ${id}`);
      return work;
    }
    const commit = kind && ((await log()).find((c) => c.sha.startsWith(id)) ?? await api(`commits/${id}`));
    if (!commit) throw new Error(`Unknown commit: ${base}`);
    return { from: commit.parents[0]?.sha ?? EMPTY, to: commit.sha };
  }

  async function tree(id) {
    if (id === EMPTY) return new Map();
    const found = await api(`git/trees/${id}?recursive=1`);
    if (!found) throw new Error('The commits of this work are not on GitHub');
    if (found.truncated) throw new Error('This repository is too large to compare here');
    return new Map(found.tree.filter((f) => f.type !== 'tree').map((f) => [f.path, f.sha]));
  }

  // read:로 시작하면 비교하지 않고 최신 커밋의 파일 하나를 통째로 본다
  const reading = (base) => /^read:(.+)$/s.exec(base)?.[1];

  async function files(base) {
    if (reading(base)) return [{ path: reading(base), status: 'A' }];
    const { from, to } = await range(base);
    if (from !== EMPTY) {
      const found = await api(`compare/${from}...${to}?per_page=100`);
      if (!found) throw new Error('The commits of this work are not on GitHub');
      if (found.files.length < 300) { // GitHub는 300개에서 자른다
        return byPath(found.files.map((f) => ({ path: f.filename, status: statuses[f.status] ?? 'M', ...(f.previous_filename && { old: f.previous_filename }) })));
      }
    }
    const [old, now] = await Promise.all([tree(from), tree(to)]);
    return byPath([...new Set([...old.keys(), ...now.keys()])].filter((path) => old.get(path) !== now.get(path))
      .map((path) => ({ path, status: !old.has(path) ? 'A' : !now.has(path) ? 'D' : 'M' })));
  }

  return {
    name,
    works,
    files,
    commits: async () => (await log()).map((c) => ({ id: c.sha.slice(0, 7), subject: c.commit.message.split('\n')[0] })),
    async contents(base, path) {
      const file = (await files(base)).find((f) => f.path === path);
      if (!file) throw new Error(`Not a changed file: ${path}`);
      if (reading(base)) {
        const after = await raw((await log())[0].sha, path);
        if (!after) throw new Error(`No such file in this repository: ${path}`);
        return { before: '', after };
      }
      const { from, to } = await range(base);
      const [before, after] = await Promise.all([
        file.status === 'A' ? '' : raw(from, file.old ?? path),
        file.status === 'D' ? '' : raw(to, path),
      ]);
      return { before, after };
    },
    async workFor(base) {
      if (reading(base)) return undefined;
      const { id, from, to } = await range(base);
      return (await works()).find((w) => (id ? w.id === id : w.from === from && w.to === to));
    },
  };
}
