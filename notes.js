import { createHash } from 'node:crypto';
import { isType } from './view.js';

// 설명을 달 수 있는 것. 타입 이름은 그 타입 전체를 가리키고, *는 메서드 밖의 변경이다.
// 같은 이름이 여럿이면 나온 순서로 #2, #3을 붙인다
export function targets(items) {
  const found = new Map();
  for (const item of items) {
    if (item.group) found.set(item.group, [...(found.get(item.group) ?? []), item]);
  }
  const seen = new Map([...found.keys()].map((id) => [id, 1]));
  for (const item of items) {
    if (isType(item)) continue;
    const id = item.name === null ? '*' : [item.group, item.name].filter(Boolean).join('::');
    const nth = (seen.get(id) ?? 0) + 1;
    seen.set(id, nth);
    found.set(nth > 1 ? `${id}#${nth}` : id, [item]);
  }
  return found;
}

export const isChanged = (items) => items.some((i) => i.status !== 'same');

// 설명을 쓴 뒤 코드가 또 바뀌었는지 알아보는 표시. 줄 번호가 밀린 것은 바뀐 것이 아니다
function mark(items, lines) {
  const code = items.flatMap((i) => i.rows).filter((r) => r.new !== undefined).map((r) => lines[r.new]).join('\n');
  return createHash('sha256').update(code).digest('hex').slice(0, 16);
}

// 에이전트가 쓴 { 이름: 설명 }을 저장할 모양으로 바꾼다. lines는 이후 코드다
export function stamp(texts, items, lines) {
  const changed = new Map([...targets(items)].filter(([, list]) => isChanged(list)));
  return Object.fromEntries(Object.entries(texts).map(([id, text]) => {
    if (!changed.has(id)) throw new Error(`Not changed: ${id} (changed: ${[...changed.keys()].join(', ')})`);
    if (typeof text !== 'string' || !text.trim()) throw new Error(`Empty note: ${id}`);
    const clean = text.trim().split(/\s*\n\s*/).map((line) => line.replace(/\s+/g, ' ')).join('\n');
    return [id, { text: clean, mark: mark(changed.get(id), lines) }];
  }));
}

// 메서드 설명은 item.note에, 타입 설명은 groups에 담는다
export function attach(items, lines, saved = {}) {
  const notes = new Map();
  const groups = {};
  for (const [id, list] of targets(items)) {
    if (!Object.hasOwn(saved, id) || !isChanged(list)) continue;
    const note = { text: saved[id].text, stale: saved[id].mark !== mark(list, lines) };
    if (id === list[0].group) groups[id] = note;
    else notes.set(list[0], note);
  }
  return { items: items.map((i) => (notes.has(i) ? { ...i, note: notes.get(i) } : i)), groups };
}
