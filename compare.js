import { changes } from './changes.js';
import { attach } from './notes.js';
import { symbolsOf } from './symbols.js';

const linesOf = (text) => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));

// 파일 하나의 메서드별 변경과 거기 달린 설명
export async function compare(repo, base, path) {
  const { before, after } = repo.contents(base, path);
  if (before.includes('\0') || after.includes('\0')) return { binary: true, items: [], groups: {}, before: [], after: [] };
  const side = async (text) => ({ lines: linesOf(text), symbols: await symbolsOf(path, text) });
  const [old, now] = [await side(before), await side(after)];
  return { ...attach(changes(old, now), now.lines, repo.notes().files?.[path]), before: old.lines, after: now.lines };
}

// 작업 전체 설명. 쓸 때와 같은 곳에서부터 비교할 때만 맞는 말이다
export function summary(repo, base) {
  const saved = repo.notes().summary;
  return saved && saved.from === repo.from(base) ? saved.text : null;
}
