import test from 'node:test';
import assert from 'node:assert/strict';
import { fold, outline, sideBySide, wordDiff } from '../view.js';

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
