import test from 'node:test';
import assert from 'node:assert/strict';
import { attach, stamp, targets } from '../notes.js';

const item = (group, name, status, news = [], kind = 'fn') => ({ group, name, kind, status, rows: news.map((n) => ({ type: 'add', new: n })) });

test('메서드와 타입을 사람이 읽을 수 있는 이름으로 가리킨다', async () => {
  const items = [item('T', 'a', 'changed'), item('T', 'T', 'changed', [], 'struct'), item('', 'f', 'same'), item('', 'f', 'changed'), item('', 'T', 'changed'), item('', null, 'changed', [], 'other')];
  assert.deepEqual([...targets(items).keys()], ['T', 'T::a', 'f', 'f#2', 'T#2', '*']);
});

test('타입 정의가 그대로여도 메서드가 바뀌었으면 타입에 책임을 적는다', async () => {
  const items = [item('T', 'T', 'same', [0], 'struct'), item('T', 'a', 'changed', [1])];
  const saved = await stamp({ T: ' 첫째\n  둘째 ' }, items, ['t', 'a1']);
  assert.deepEqual((await attach(items, ['t', 'a1'], saved)).groups, { T: { text: '첫째\n둘째', stale: false } });
  assert.equal((await attach(items, ['t', 'a2'], saved)).groups.T.stale, true);
  await assert.rejects(stamp({ T: 'x' }, [item('T', 'a', 'same')], []), /T/);
});

test('설명을 바뀐 메서드에 붙이고, 그 뒤 코드가 또 바뀌면 낡았다고 알린다', async () => {
  const items = [item('T', 'a', 'changed', [0]), item('T', 'b', 'changed', [1]), item('T', 'c', 'same', [2])];
  const saved = await stamp({ 'T::a': '  a를  고침 ', 'T::b': 'b를 고침' }, items, ['a1', 'b1', 'c1']);
  const shown = await attach(items, ['a1', 'b2', 'c1'], saved);
  assert.deepEqual(shown.items.map((i) => i.note), [{ text: 'a를 고침', stale: false }, { text: 'b를 고침', stale: true }, undefined]);
});

test('자리가 옮겨져도 코드가 그대로면 낡지 않았다', async () => {
  const saved = await stamp({ a: '고침' }, [item('', 'a', 'changed', [0])], ['a1']);
  assert.equal((await attach([item('', 'a', 'changed', [1])], ['new', 'a1'], saved)).items[0].note.stale, false);
});

test('지운 메서드에도 설명을 붙인다', async () => {
  const gone = [item('', 'a', 'removed')];
  assert.deepEqual((await attach(gone, [], await stamp({ a: '안 써서 지움' }, gone, []))).items[0].note, { text: '안 써서 지움', stale: false });
});

test('이제 안 바뀐 것이 된 메서드에는 설명을 붙이지 않는다', async () => {
  const saved = await stamp({ a: '고침' }, [item('', 'a', 'changed', [0])], ['a1']);
  assert.equal((await attach([item('', 'a', 'same', [0])], ['a1'], saved)).items[0].note, undefined);
});

test('없는 메서드, 안 바뀐 메서드, 빈 설명은 저장하지 않고 알린다', async () => {
  const items = [item('', 'a', 'changed', [0]), item('', 'b', 'same', [1])];
  await assert.rejects(stamp({ typo: 'x' }, items, ['a', 'b']), /typo.*a/s);
  await assert.rejects(stamp({ b: 'x' }, items, ['a', 'b']), /b/);
  await assert.rejects(stamp({ a: ' ' }, items, ['a', 'b']), /a/);
  await assert.rejects(stamp({ a: 3 }, items, ['a', 'b']), /a/);
});

test('나누지 못하던 파일을 이제 나눠도 파일 전체에 단 설명이 남는다', async () => {
  const row = (name, status, n) => ({ group: '', name, kind: 'section', status, rows: [{ type: 'add', new: n }] });
  const whole = [{ ...row(null, 'added', 0), rows: [{ type: 'add', new: 0 }, { type: 'add', new: 1 }] }];
  const saved = await stamp({ '*': '전체' }, whole, ['a', 'b']);
  const { items } = await attach([row('A', 'same', 0), row('B', 'changed', 1)], ['a', 'b'], saved);
  assert.deepEqual(items.map((i) => i.note), [undefined, { text: '전체', stale: false }]);
});
