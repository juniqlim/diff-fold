import test from 'node:test';
import assert from 'node:assert/strict';
import { flat, fold, layout, outline, paint, place, sideBySide, signTokens, wordDiff } from '../view.js';

const item = (group, name, status) => ({ group, name, status });

test('지운 줄과 추가한 줄을 나란히 놓는다', () => {
  const rows = [{ type: 'same', old: 0, new: 0 }, { type: 'del', old: 1 }, { type: 'del', old: 2 }, { type: 'add', new: 1 }, { type: 'same', old: 3, new: 2 }];
  assert.deepEqual(sideBySide(rows), [
    { old: 0, new: 0, changed: false },
    { old: 1, new: 1, changed: true },
    { old: 2, new: undefined, changed: true },
    { old: 3, new: 2, changed: false },
  ]);
});

test('변경에서 먼 줄은 접는다', () => {
  const pairs = Array.from({ length: 20 }, (_, i) => ({ old: i, new: i, changed: i === 10 }));
  assert.deepEqual(fold(pairs, 3).map((p) => [p.hidden, p.pairs.length]), [[true, 7], [false, 7], [true, 6]]);
});

test('한두 줄은 접지 않고, 변경이 없으면 전부 보여준다', () => {
  const pairs = (n, at) => Array.from({ length: n }, (_, i) => ({ old: i, new: i, changed: i === at }));
  assert.deepEqual(fold(pairs(9, 5), 3).map((p) => p.hidden), [false]);
  assert.deepEqual(fold(pairs(50, -1), 3).map((p) => p.hidden), [false]);
  assert.deepEqual(fold([], 3), []);
});

test('묶음별로 바뀐 것과 안 바뀐 것을 나누고 테스트는 뒤로 보낸다', () => {
  const groups = outline([
    item('tests', 't1', 'added'), item('Tab', 'a', 'same'), item('Tab', 'b', 'changed'), item('Etc', 'z', 'same'), item('Tab', 'c', 'removed'), item('', null, 'changed'),
  ]);
  assert.deepEqual(groups.map((g) => [g.group, g.test, g.changed.map((i) => i.name), g.same.map((i) => i.name)]), [
    ['Tab', false, ['b', 'c'], ['a']],
    ['', false, [null], []],
    ['Etc', false, [], ['z']],
    ['tests', true, ['t1'], []],
  ]);
});

test('시그니처에서 달라진 단어만 짚는다', () => {
  assert.deepEqual(wordDiff('fn a(d: &D, h: f32)', 'fn a(d: &D, header: &Header)'), [['fn a(d: &D, ', 'h: f32', ')'], ['fn a(d: &D, ', 'header: &Header', ')']]);
  assert.deepEqual(wordDiff('fn a()', 'fn a(x)'), [['fn a(', '', ')'], ['fn a(', 'x', ')']]);
  assert.deepEqual(wordDiff('fn a()', 'fn a()'), [['fn a()', '', ''], ['fn a()', '', '']]);
});

test('선언과 메서드 밖의 변경은 따로 모으고, 책임을 적은 타입은 메서드가 없어도 보인다', () => {
  const item = (group, name, status, kind = 'fn') => ({ group, name, status, kind });
  const items = [
    item('', 'MAX', 'added', 'const'), item('P', 'P', 'added', 'struct'), item('P', 'go', 'added'), item('Held', 'Held', 'added', 'enum'),
    item('Plain', 'Plain', 'changed', 'struct'), item('Plain', 'old', 'same'), item('tests', 'N', 'added', 'const'), item('', null, 'changed', 'other'),
  ];
  const names = (list) => list.map((i) => i.name);
  const { main, tests, still, outside } = layout(items, { Held: {} });
  assert.deepEqual(main.map((g) => [g.group, names(g.changed)]), [['P', ['go']], ['Held', []]]);
  assert.deepEqual(names(outside), ['MAX', 'P', 'Held', 'Plain', null]);
  assert.deepEqual(still.map((g) => [g.group, names(g.same)]), [['Plain', ['old']]]);
  assert.deepEqual(tests.map((g) => names(g.changed)), [['N']]);
});

test('나눌 메서드가 없는 파일은 그대로 보여준다', () => {
  const { main, outside } = layout([{ group: '', name: null, kind: 'other', status: 'changed' }], {});
  assert.equal(main[0].changed.length, 1);
  assert.equal(outside.length, 0);
});

test('에이전트에 붙여 넣을 위치를 만든다', () => {
  const item = { group: 'openRepo', name: 'known', kind: 'fn' };
  const lines = ['a', 'b', 'c'];
  assert.equal(place('git.js', item, lines, 1, 1), 'git.js:2 openRepo::known');
  assert.equal(place('git.js', item, lines, 2, 1), 'git.js:2-3 openRepo::known', '거꾸로 골라도 된다');
  assert.equal(place('a.js', { group: '', name: null, kind: 'other' }, lines, 0, 0), 'a.js:1');
  assert.equal(place('a.js', { group: 'open', name: 'open', kind: 'fn' }, lines, 0, 0), 'a.js:1 open');
  assert.equal(place('a.java', { group: 'tests::A', name: 'A', kind: 'class' }, lines, 0, 0), 'a.java:1 A');
});

test('지금 파일에 없는 코드는 내용까지 넣는다', () => {
  const text = place('git.js', { group: '', name: 'known', kind: 'fn' }, ['a', '```', 'c'], 0, 1, 'before the change');
  assert.equal(text, 'git.js:1-2 known (before the change)\n````\na\n```\n````\n');
});

test('한 줄을 칠할 조각으로 나누고 글자를 빠뜨리지 않는다', () => {
  assert.deepEqual(paint('let a = 1;', [[0, 3, 'keyword'], [8, 9, 'number']]),
    [{ text: 'let', kind: 'keyword' }, { text: ' a = ' }, { text: '1', kind: 'number' }, { text: ';' }]);
  assert.deepEqual(paint('그대로'), [{ text: '그대로' }]);
  assert.deepEqual(paint('', []), []);
});

test('한 줄의 일부만 칠할 수 있다', () => {
  assert.deepEqual(paint('let a = 12;', [[0, 3, 'keyword'], [8, 10, 'number']], 1, 9),
    [{ text: 'et', kind: 'keyword' }, { text: ' a = ' }, { text: '1', kind: 'number' }]);
});

test('한 줄로 편 시그니처에 원래 코드의 색을 옮긴다', () => {
  const lines = ['x', '  fn go(', '    a: A,', '  ) {'];
  const tokens = [[], [[2, 4, 'keyword'], [5, 7, 'function']], [[7, 8, 'type']], []];
  assert.deepEqual(signTokens('fn go(a: A)', lines, tokens, { row: 1, column: 2 }), [[0, 2, 'keyword'], [3, 5, 'function'], [9, 10, 'type']]);
});

const fn = (group, name, status = 'same') => ({ group, name, kind: 'fn', status });
const tree = (list) => list.map((i) => (i.inner ? [i.name, tree(i.inner.changed), tree(i.inner.same)] : i.name));
const brief = (items) => outline(items).map((g) => [g.group, tree(g.changed), tree(g.same)]);

test('안쪽 함수는 바깥 함수 아래에 넣는다', () => {
  assert.deepEqual(brief([fn('', 'a', 'added'), fn('b', 'b', 'added'), fn('b', 'in', 'added'), fn('b', 'keep'), fn('', 'c', 'added')]),
    [['', ['a', ['b', ['in'], ['keep']], 'c'], []]]);
});

test('안쪽 함수만 바뀌어도 바깥 함수를 함께 보인다', () => {
  const items = [fn('b', 'b'), fn('b::in', 'in'), fn('b::in', 'deep', 'changed'), fn('d', 'd'), fn('d', 'e')];
  assert.deepEqual(brief(items), [['', [['b', [['in', ['deep'], []]], []]], [['d', [], ['e']]]]]);
  assert.equal(flat(outline(items)[0].changed).length, 3);
});

test('메서드의 안쪽 함수는 클래스 묶음에 남고, 이름이 클래스와 같은 생성자는 메서드다', () => {
  assert.deepEqual(brief([{ ...fn('A', 'A', 'changed'), kind: 'class' }, fn('A', 'A', 'changed'), fn('A::go', 'go', 'changed'), fn('A::go', 'in', 'changed')]),
    [['A', ['A', 'A', ['go', ['in'], []]], []]]);
});

test('묶음이 없는 함수는 앞 클래스의 메서드로 보이지 않게 맨 앞에 둔다', () => {
  assert.deepEqual(brief([fn('A', 'x', 'changed'), fn('', 'y', 'changed')]).map(([group]) => group), ['', 'A']);
});
