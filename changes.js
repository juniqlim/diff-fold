import { outerOf, ownersOf } from './view.js';

// Myers 알고리즘. 이전 줄과 이후 줄을 맞춰 same/del/add 목록으로 만든다
export function lineDiff(a, b) {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const n = a.length - head - tail;
  const m = b.length - head - tail;

  const trace = [];
  let v = new Map([[1, 0]]);
  search: for (let d = 0; d <= n + m; d++) {
    trace.push(v);
    v = new Map(v);
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v.get(k - 1) < v.get(k + 1)) ? v.get(k + 1) : v.get(k - 1) + 1;
      while (x < n && x - k < m && a[head + x] === b[head + x - k]) x++;
      v.set(k, x);
      if (x >= n && x - k >= m) break search;
    }
  }

  const middle = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0; d--) {
    const prev = trace[d];
    const k = x - y;
    const down = k === -d || (k !== d && prev.get(k - 1) < prev.get(k + 1));
    const px = d === 0 ? 0 : prev.get(down ? k + 1 : k - 1);
    const py = d === 0 ? 0 : px - (down ? k + 1 : k - 1);
    while (x > px && y > py) middle.push({ type: 'same', old: head + --x, new: head + --y });
    if (d === 0) break;
    if (down) middle.push({ type: 'add', new: head + --y });
    else middle.push({ type: 'del', old: head + --x });
  }
  middle.reverse();

  const rows = [];
  for (let i = 0; i < head; i++) rows.push({ type: 'same', old: i, new: i });
  let adds = [];
  for (const row of middle) { // 이어진 변경에서는 지운 줄을 먼저 둔다
    if (row.type === 'add') adds.push(row);
    else {
      if (row.type === 'same') { rows.push(...adds); adds = []; }
      rows.push(row);
    }
  }
  rows.push(...adds);
  for (let i = tail; i > 0; i--) rows.push({ type: 'same', old: a.length - i, new: b.length - i });
  return rows;
}

const range = (start, end) => Array.from({ length: end - start + 1 }, (_, i) => start + i);

// 모든 줄을 메서드 하나 또는 기타에 정확히 한 번씩 나눠 담는다. 그래야 빠지는 변경이 없다
function split({ lines, symbols }) {
  const taken = new Set();
  const seen = new Map();
  const parts = new Map();
  // 함수 안의 함수처럼 겹치면 더 작은 쪽이 갖는다
  const own = new Map();
  for (const symbol of [...symbols].sort((a, b) => (a.end - a.start) - (b.end - b.start))) {
    const rows = range(symbol.start, symbol.end).filter((i) => !taken.has(i));
    rows.forEach((i) => taken.add(i));
    own.set(symbol, rows);
  }
  const owners = ownersOf(symbols);
  for (const symbol of symbols) {
    // 안쪽 함수가 생기거나 없어지면 묶음이 달라지지만 같은 함수다
    const home = owners.get(symbol.group) === symbol ? outerOf(symbol) : symbol.group;
    const name = JSON.stringify([home, symbol.name, symbol.kind]);
    const nth = seen.get(name) ?? 0;
    seen.set(name, nth + 1);
    parts.set(`${name}#${nth}`, { symbol, rows: own.get(symbol) });
  }
  return { parts, rest: lines.map((_, i) => i).filter((i) => !taken.has(i)) };
}

// 메서드마다 무엇이 바뀌었는지. name이 null이면 메서드 밖의 변경이다
export function changes(before, after) {
  const old = split(before);
  const now = split(after);
  const compare = (was, now, oldRows, newRows) => {
    const symbol = now ?? was;
    const rows = lineDiff(oldRows.map((i) => before.lines[i]), newRows.map((i) => after.lines[i]))
      .map(({ type, old: o, new: n }) => ({
        type,
        ...(o !== undefined && { old: oldRows[o] }),
        ...(n !== undefined && { new: newRows[n] }),
      }));
    const added = rows.filter((r) => r.type === 'add').length;
    const removed = rows.filter((r) => r.type === 'del').length;
    const status = !was ? 'added' : !now ? 'removed' : added || removed ? 'changed' : 'same';
    return {
      group: was?.group.length > symbol.group.length ? was.group : symbol.group, // 한쪽에만 안쪽 함수가 있으면 그것을 담는 묶음
      name: symbol.name, kind: symbol.kind, status, added, removed, rows,
      before: was?.signature ?? null, after: now?.signature ?? null, beforeAt: was?.at, afterAt: now?.at, body: was?.body !== now?.body,
    };
  };

  const list = [];
  for (const [key, { symbol, rows }] of now.parts) {
    const was = old.parts.get(key);
    list.push(compare(was?.symbol, symbol, was?.rows ?? [], rows));
  }
  for (const [key, { symbol, rows }] of old.parts) {
    if (!now.parts.has(key)) list.push(compare(symbol, null, rows, []));
  }
  const other = { group: '', name: null, kind: 'other' };
  const rest = compare(other, other, old.rest, now.rest);
  if (rest.status !== 'same') list.push(rest);
  return list;
}
