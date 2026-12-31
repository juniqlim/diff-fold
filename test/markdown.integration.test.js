import test from 'node:test';
import assert from 'node:assert/strict';
import { compare } from '../compare.js';
import { symbolsOf } from '../symbols.js';
import { outline } from '../view.js';

const brief = async (text) => (await symbolsOf('a.md', text)).map((s) => [s.group, s.name, s.start + 1, s.end + 1]);
const repo = (before, after) => ({ contents: async () => ({ before, after }), workFor: async () => null });
const read = async (text) => Object.values((await compare(repo('', text), 'read:a.md', 'a.md')).html).join('');

test('제목마다 나누고 아래 제목은 위 제목에 넣는다', async () => {
  assert.deepEqual(await brief('# A\n글\n## B\n```sh\n# 제목 아님\n```\n### C\n## D\n끝\n'),
    [['A', 'A', 1, 2], ['A::B', 'B', 3, 6], ['A::B', 'C', 7, 7], ['A', 'D', 8, 9]]);
  assert.deepEqual((await symbolsOf('a.md', '## `x`  y ##\n\nB\n===\n')).map((s) => s.signature), ['## `x` y', '# B']);
});

test('첫 제목 앞의 글과 머리 정보도 하나로 나눈다', async () => {
  assert.deepEqual(await brief('---\nname: x\n---\n\n# A\n'), [['', 'Intro', 1, 4], ['', 'A', 5, 5]]);
  assert.deepEqual(await brief('\n# A\n'), [['', 'A', 2, 2]]);
  assert.deepEqual(await brief('제목 없는 글\n'), []);
});

test('바뀐 제목만 바뀐 것으로 본다', async () => {
  const { items, html } = await compare(repo('# A\n## B\n1\n## C\n2\n', '# A\n## B\n1\n## C\n3\n'), '', 'a.md');
  assert.deepEqual(items.map((i) => [i.name, i.status]), [['A', 'same'], ['B', 'same'], ['C', 'changed']]);
  const [{ changed: [a] }] = outline(items);
  assert.deepEqual([a.name, a.inner.changed.map((i) => i.name)], ['A', ['C']]);
  assert.equal(html, undefined, '비교는 원문으로 보인다');
});

test('제목 이름이 test여도 테스트로 묶지 않는다', async () => {
  const { items } = await compare(repo('', '# A\n## Test\n### x\n'), 'read:a.md', 'a.md');
  assert.deepEqual(outline(items).map((g) => [g.group, g.test]), [['', false]]);
});

test('읽을 때는 제목마다 서식을 입힌다', async () => {
  const { html } = await compare(repo('', '# A\n[x][r]\n\n## B\n|a|\n|-|\n|1|\n\n[r]: https://a.b\n'), 'read:a.md', 'a.md');
  assert.deepEqual(Object.keys(html), ['0', '3']);
  assert.match(html[0], /^<p><a href="https:\/\/a\.b" target="_blank" rel="noopener noreferrer">x<\/a><\/p>\n$/, '다른 제목 아래에 적은 주소도 찾는다');
  assert.match(html[3], /<td>1<\/td>/);
  assert.deepEqual((await compare(repo('', '# A\n## B\n글\n'), 'read:a.md', 'a.md')).html, { 0: '', 1: '<p>글</p>\n' });
  assert.match(await read('제목 없는 **글**\n'), /<strong>글<\/strong>/);
  assert.match(await read('---\nname: x\n---\n# A\n'), /<pre><code>name: x\n?<\/code><\/pre>/);
});

test('아는 언어의 코드 블록은 칠한다', async () => {
  assert.match(await read('```kotlin\nval a = "<b>"\n```\n'), /<span class="keyword">val<\/span> a = <span class="string">&quot;&lt;b&gt;&quot;<\/span>/);
  assert.match(await read('```sh\necho <a>\n```\n'), /<pre><code>echo &lt;a&gt;/);
});

test('문서에 든 HTML과 위험한 주소는 쓰지 않는다', async () => {
  const html = await read('<img src=x onerror=alert(1)>\n\n[a](javascript:alert(1)) [b](./b.md) ![c"<](./c.png) ![d](https://a.b/d.png)\n\n```"><script>\nx\n```\n');
  assert.doesNotMatch(html, /<img src=x|<script|href=|c\.png/);
  assert.match(html, /<a>b<\/a>/);
  assert.match(html, /<img src="https:\/\/a\.b\/d\.png" alt="d"/);
});
