import { compare, summary } from './compare.js';
import { supports } from './symbols.js';

// 화면이 묻는 것에 답한다. 저장소가 내 컴퓨터에 있든 GitHub에 있든 같다
export function routes(repo) {
  const base = (query) => query.get('base') ?? '';
  return {
    async '/api/repo'() {
      const [commits, works] = [await repo.commits(), await repo.works()];
      return { name: repo.name, root: repo.root, commits, works: works.map(({ id, at, summary: text }) => ({ id, at, title: text.split('\n')[0] })) };
    },
    '/api/files': async (query) => [...await repo.files(base(query))].sort((a, b) => supports(b.path) - supports(a.path)),
    '/api/summary': async (query) => ({ text: await summary(repo, base(query)) }),
    '/api/changes': (query) => compare(repo, base(query), query.get('file')),
  };
}
