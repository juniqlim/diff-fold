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
