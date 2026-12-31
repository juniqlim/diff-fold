import test from 'node:test';
import assert from 'node:assert/strict';
import { changes, lineDiff } from '../changes.js';

const sym = (group, name, start, end) => ({ group, name, kind: 'fn', start, end });
const brief = (list) => list.map((c) => [c.group, c.name, c.status, c.added, c.removed]);

test('줄 단위로 이전과 이후를 맞춘다', () => {
  assert.deepEqual(lineDiff(['a', 'b', 'c'], ['a', 'x', 'c', 'd']), [
    { type: 'same', old: 0, new: 0 },
    { type: 'del', old: 1 },
    { type: 'add', new: 1 },
    { type: 'same', old: 2, new: 2 },
    { type: 'add', new: 3 },
  ]);
  assert.deepEqual(lineDiff([], []), []);
});

test('내용이 바뀐 메서드만 바뀐 것으로 본다', () => {
  const before = { lines: ['fn a', 'fn b', 'fn gone'], symbols: [sym('T', 'a', 0, 0), sym('T', 'b', 1, 1), sym('', 'gone', 2, 2)] };
  const after = { lines: ['fn new', 'fn a', 'fn b!'], symbols: [sym('', 'new', 0, 0), sym('T', 'a', 1, 1), sym('T', 'b', 2, 2)] };
  assert.deepEqual(brief(changes(before, after)), [
    ['', 'new', 'added', 1, 0],
    ['T', 'a', 'same', 0, 0],
    ['T', 'b', 'changed', 1, 1],
    ['', 'gone', 'removed', 0, 1],
  ]);
});

test('메서드 밖의 변경은 기타로 묶고, 없으면 만들지 않는다', () => {
  const before = { lines: ['use a;', 'fn a'], symbols: [sym('', 'a', 1, 1)] };
  const after = { lines: ['use b;', 'fn a'], symbols: [sym('', 'a', 1, 1)] };
  assert.deepEqual(brief(changes(before, after)), [['', 'a', 'same', 0, 0], ['', null, 'changed', 1, 1]]);
  assert.deepEqual(brief(changes(after, after)), [['', 'a', 'same', 0, 0]]);
});

test('이름이 같은 메서드가 여럿이면 나온 순서로 짝짓는다', () => {
  const side = (second) => ({ lines: ['fn a 1', second], symbols: [sym('T', 'a', 0, 0), sym('T', 'a', 1, 1)] });
  assert.deepEqual(brief(changes(side('fn a 2'), side('fn a 3'))), [['T', 'a', 'same', 0, 0], ['T', 'a', 'changed', 1, 1]]);
});

test('파일이 새로 생기거나 지워져도 된다', () => {
  const none = { lines: [], symbols: [] };
  const file = { lines: ['fn a'], symbols: [sym('', 'a', 0, 0)] };
  assert.deepEqual(brief(changes(none, file)), [['', 'a', 'added', 1, 0]]);
  assert.deepEqual(brief(changes(file, none)), [['', 'a', 'removed', 0, 1]]);
});

test('시그니처와 본문 중 무엇이 바뀌었는지 구분한다', () => {
  const side = (signature, body) => ({ lines: [signature + body], symbols: [{ ...sym('', 'a', 0, 0), signature, body }] });
  const one = (before, after) => {
    const [{ before: b, after: a, body }] = changes(before, after);
    return [b, a, body];
  };
  assert.deepEqual(one(side('fn a()', '{1}'), side('fn a(x)', '{1}')), ['fn a()', 'fn a(x)', false]);
  assert.deepEqual(one(side('fn a()', '{1}'), side('fn a()', '{2}')), ['fn a()', 'fn a()', true]);
  assert.deepEqual(one({ lines: [], symbols: [] }, side('fn a()', '{2}')), [null, 'fn a()', true]);
});

test('안쪽 함수가 처음 생기거나 모두 없어져도 바깥 함수는 같은 함수다', () => {
  const plain = { lines: ['a {', 'x', '}'], symbols: [sym('', 'a', 0, 2)] };
  const nested = { lines: ['a {', 'in', '', 'x', '}'], symbols: [sym('a', 'a', 0, 4), sym('a', 'in', 1, 2)] };
  assert.deepEqual(brief(changes(plain, nested)), [['a', 'a', 'same', 0, 0], ['a', 'in', 'added', 2, 0]]);
  assert.deepEqual(brief(changes(nested, plain)), [['a', 'a', 'same', 0, 0], ['a', 'in', 'removed', 0, 2]]);
});
