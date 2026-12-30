// 화면에 그릴 모양을 계산한다. DOM은 모른다

export function sideBySide(rows) {
  const pairs = [];
  let dels = [];
  let adds = [];
  const flush = () => {
    for (let i = 0; i < Math.max(dels.length, adds.length); i++) pairs.push({ old: dels[i], new: adds[i], changed: true });
    dels = [];
    adds = [];
  };
  for (const row of rows) {
    if (row.type === 'del') dels.push(row.old);
    else if (row.type === 'add') adds.push(row.new);
    else {
      flush();
      pairs.push({ old: row.old, new: row.new, changed: false });
    }
  }
  flush();
  return pairs;
}

// 변경 주변 context줄만 남기고 나머지는 접힌 묶음으로 만든다
export function fold(pairs, context) {
  if (!pairs.length) return [];
  if (!pairs.some((p) => p.changed)) return [{ hidden: false, pairs }];
  const near = new Array(pairs.length).fill(false);
  pairs.forEach((p, i) => {
    if (p.changed) near.fill(true, Math.max(0, i - context), i + context + 1);
  });
  const parts = [];
  for (let i = 0; i < pairs.length;) {
    let end = i;
    while (end < pairs.length && near[end] === near[i]) end++;
    const hidden = !near[i] && end - i > 2; // 두 줄까지는 접는 표시가 더 크다
    const last = parts.at(-1);
    if (last && last.hidden === hidden) last.pairs.push(...pairs.slice(i, end));
    else parts.push({ hidden, pairs: pairs.slice(i, end) });
    i = end;
  }
  return parts;
}

// 앞뒤로 같은 단어를 떼어 [같은 앞, 달라진 가운데, 같은 뒤]로 나눈다
export function wordDiff(before, after) {
  const words = [before, after].map((text) => text.match(/\w+|\s+|[^\w\s]/gu) ?? []);
  const [a, b] = words;
  const max = Math.min(a.length, b.length);
  let head = 0;
  while (head < max && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < max - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return words.map((w) => [w.slice(0, head), w.slice(head, w.length - tail), w.slice(w.length - tail)].map((part) => part.join('')));
}

const isTest = (group) => group.split('::').some((part) => /^tests?$/.test(part));

export function outline(items) {
  const groups = new Map();
  for (const item of items) {
    // 메서드 밖의 변경은 최상위 함수와 섞이지 않게 따로 둔다
    const key = item.name === null ? null : item.group;
    if (!groups.has(key)) groups.set(key, { group: item.group, test: isTest(item.group), changed: [], same: [] });
    groups.get(key)[item.status === 'same' ? 'same' : 'changed'].push(item);
  }
  const rank = (g) => (g.test ? 2 : 0) + (g.changed.length ? 0 : 1);
  return [...groups.values()].sort((a, b) => rank(a) - rank(b));
}

export const isType = (item) => ['struct', 'enum', 'union', 'class', 'interface'].includes(item.kind);
const isOutside = (item) => item.name === null || isType(item) || ['const', 'static', 'type'].includes(item.kind);

// 책임을 먼저 읽도록 선언과 import는 outside로 모은다. notes는 타입별 설명이다
export function layout(items, notes) {
  const groups = outline(items);
  if (items.length === 1 && items[0].name === null) return { main: groups, tests: [], still: [], outside: [] };
  const rest = groups.filter((g) => !g.test).map((g) => ({ ...g, changed: g.changed.filter((i) => !isOutside(i)) }));
  const isMain = (g) => g.changed.length > 0 || Object.hasOwn(notes, g.group);
  return {
    main: rest.filter(isMain),
    tests: groups.filter((g) => g.test),
    still: rest.filter((g) => !isMain(g) && g.same.length),
    outside: items.filter((i) => i.status !== 'same' && isOutside(i) && !isTest(i.group)),
  };
}

// 에이전트에 붙여 넣으면 찾아갈 수 있는 위치. 지금 파일에 없는 코드면 missing에 이유를 받아 내용까지 넣는다
export function place(path, item, lines, from, to, missing) {
  const [start, end] = from < to ? [from, to] : [to, from];
  const names = item.group.split('::').filter((part, i) => part && !(i === 0 && part === 'tests'));
  if (item.name !== null && names.at(-1) !== item.name) names.push(item.name);
  const where = [`${path}:${start + 1}${end > start ? `-${end + 1}` : ''}`, names.join('::'), missing && `(${missing})`].filter(Boolean).join(' ');
  if (!missing) return where;
  const code = lines.slice(start, end + 1).join('\n');
  const fence = '`'.repeat(Math.max(3, ...[...code.matchAll(/`+/g)].map(([ticks]) => ticks.length + 1)));
  return `${where}\n${fence}\n${code}\n${fence}\n`;
}
