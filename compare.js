import { changes } from './changes.js';
import { render } from './markdown.js';
import { attach } from './notes.js';
import { isMarkdown, symbolsOf, tokensOf } from './symbols.js';

const linesOf = (text) => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));

// 파일 하나의 메서드별 변경과 거기 달린 설명
export async function compare(repo, base, path) {
  const { before, after } = await repo.contents(base, path);
  if (before.includes('\0') || after.includes('\0')) return { binary: true, items: [], groups: {}, before: [], after: [], tokens: { before: [], after: [] } };
  const side = async (text) => ({ lines: linesOf(text), symbols: await symbolsOf(path, text) });
  const [old, now] = [await side(before), await side(after)];
  const work = await repo.workFor(base);
  const tokens = { before: await tokensOf(path, before), after: await tokensOf(path, after) };
  // 비교할 때는 바뀐 줄이 보이게 원문으로 둔다
  const html = base.startsWith('read:') && isMarkdown(path) ? await render(after, tokensOf) : undefined;
  return { ...await attach(changes(old, now), now.lines, work?.files[path]), before: old.lines, after: now.lines, tokens, html };
}

export const summary = async (repo, base) => (await repo.workFor(base))?.summary ?? null;
