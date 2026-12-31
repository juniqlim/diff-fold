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

// 한 줄의 from부터 to까지를 색이 있는 조각과 없는 조각으로 나눈다. tokens는 [시작, 끝, 종류] 목록이다
export function paint(text, tokens = [], from = 0, to = text.length) {
  const parts = [];
  let at = from;
  for (const [first, last, kind] of tokens) {
    const start = Math.max(first, from);
    const end = Math.min(last, to);
    if (start >= end) continue;
    if (start > at) parts.push({ text: text.slice(at, start) });
    parts.push({ text: text.slice(start, end), kind });
    at = end;
  }
  if (at < to) parts.push({ text: text.slice(at, to) });
  return parts;
}

// 시그니처는 원래 코드에서 줄바꿈과 끝 쉼표를 뺀 한 줄이다. 원래 코드를 따라가며 색을 옮긴다. at은 시작 위치다
export function signTokens(signature, lines, tokens, at) {
  const found = [];
  let { row, column } = at;
  const char = () => lines[row]?.[column] ?? '\n';
  const next = () => {
    if (++column > (lines[row]?.length ?? 0)) {
      row++;
      column = 0;
    }
  };
  for (let i = 0; i < signature.length; i++) {
    while (row < lines.length && signature[i] !== ' ' && char() !== signature[i] && /[\s,]/.test(char())) next();
    const kind = tokens[row]?.find(([start, end]) => start <= column && column < end)?.[2];
    const last = found.at(-1);
    if (kind && last?.[1] === i && last[2] === kind) last[1]++;
    else if (kind) found.push([i, i + 1, kind]);
    next();
  }
  return found;
}

const isTest = (group) => group.split('::').some((part) => /^tests?$/.test(part));

export const isType = (item) => ['struct', 'enum', 'union', 'class', 'interface'].includes(item.kind);

// 안쪽 함수가 있는 함수를 [묶음 이름, 함수]로 찾는다. 이름이 타입과 같은 생성자는 아니다
export function ownersOf(items) {
  const types = new Set(items.filter(isType).map((i) => i.group));
  const owners = new Map();
  for (const item of items) {
    const own = ['fn', 'section'].includes(item.kind) && (item.group === item.name || item.group.endsWith(`::${item.name}`));
    if (own && !types.has(item.group) && !owners.has(item.group)) owners.set(item.group, item);
  }
  return owners;
}

// 바깥 함수가 놓인 곳. 묶음 이름에서 자기 이름을 뺀다
export const outerOf = ({ group, name }) => group.slice(0, -name.length).replace(/::$/, '');

// 묶음마다 바뀐 것과 안 바뀐 것을 나눈다. 안쪽 함수는 바깥 함수의 inner에 같은 모양으로 담는다
export function outline(items) {
  const owners = ownersOf(items);
  const inners = new Map([...owners.keys()].map((group) => [group, { changed: [], same: [] }]));
  const groups = new Map();
  const place = (key, group) => {
    if (inners.has(key)) return inners.get(key);
    if (!groups.has(key)) groups.set(key, { group, test: isTest(group), changed: [], same: [] });
    return groups.get(key);
  };
  const touched = (group) => items.some((i) => i.status !== 'same' && (i.group === group || (owners.has(i.group) && i.group.startsWith(`${group}::`))));
  for (const item of items) {
    const { group, name, status } = item;
    if (owners.get(group) === item) {
      const outer = outerOf(item);
      place(outer, outer)[touched(group) ? 'changed' : 'same'].push({ ...item, inner: inners.get(group) });
    } else {
      // 메서드 밖의 변경은 최상위 함수와 섞이지 않게 따로 둔다
      place(name === null ? null : group, group)[status === 'same' ? 'same' : 'changed'].push(item);
    }
  }
  const rank = (g) => (g.test ? 4 : 0) + (g.changed.length ? 0 : 2) + (g === groups.get('') ? 0 : 1); // 제목이 없는 묶음은 앞 묶음에 속해 보이지 않게 먼저 둔다
  return [...groups.values()].sort((a, b) => rank(a) - rank(b));
}

// 안쪽 함수까지 모두 편다
export const flat = (list) => list.flatMap((i) => [i, ...(i.inner ? flat([...i.inner.changed, ...i.inner.same]) : [])]);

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
