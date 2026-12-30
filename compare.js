import { changes } from './changes.js';
import { attach } from './notes.js';
import { symbolsOf } from './symbols.js';

const linesOf = (text) => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));

// 설명은 쓸 때와 같은 곳에서부터 비교할 때만 맞는 말이다. 더 앞에서부터 보면 다른 작업이 섞인다
function notesFor(repo, base) {
  const saved = repo.notes();
  return saved.from === repo.from(base) ? saved : {};
}

// 파일 하나의 메서드별 변경과 거기 달린 설명
export async function compare(repo, base, path) {
  const { before, after } = repo.contents(base, path);
  if (before.includes('\0') || after.includes('\0')) return { binary: true, items: [], groups: {}, before: [], after: [] };
  const side = async (text) => ({ lines: linesOf(text), symbols: await symbolsOf(path, text) });
  const [old, now] = [await side(before), await side(after)];
  return { ...attach(changes(old, now), now.lines, notesFor(repo, base).files?.[path]), before: old.lines, after: now.lines };
}

export const summary = (repo, base) => notesFor(repo, base).summary ?? null;
