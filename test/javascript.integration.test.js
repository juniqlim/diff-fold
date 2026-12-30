import test from 'node:test';
import assert from 'node:assert/strict';
import { changes } from '../changes.js';
import { symbolsOf } from '../symbols.js';

const brief = async (code, file = 'a.js') => (await symbolsOf(file, code)).map((s) => [s.group, s.name, s.kind, s.start + 1, s.end + 1]);

test('JavaScript의 함수, 클래스, 상수를 뽑는다', async () => {
  assert.deepEqual(await brief(`import x from 'x';

// 설명
export function a(b) {
  return b;
}
const MAX = 3; // 뒤에 붙은 말
export const add = (p, q) => p + q;
export default class T extends U {
  count = 0;
  /** 문서 */
  static async go(n) { return n; }
  #hide = () => 1;
}
exports.old = function () {};
if (x) a();
`), [
    ['', 'a', 'fn', 3, 6], ['', 'MAX', 'const', 7, 7], ['', 'add', 'fn', 8, 8],
    ['T', 'T', 'class', 9, 14], ['T', 'go', 'fn', 11, 12], ['T', '#hide', 'fn', 13, 13], ['', 'exports.old', 'fn', 15, 15],
  ]);
});

test('함수 안의 여러 줄짜리 함수는 바깥 함수의 묶음에 따로 넣는다', async () => {
  const code = `export function open(dir) {
  const short = () => 1;
  // 읽는다
  function read() {
    return short();
  }
  return {
    read,
    save(x) {
      return x;
    },
    list: () => {
      return [];
    },
  };
}
`;
  assert.deepEqual(await brief(code), [
    ['open', 'open', 'fn', 1, 16], ['open', 'read', 'fn', 3, 6], ['open', 'save', 'fn', 9, 11], ['open', 'list', 'fn', 12, 14],
  ]);
  const side = async (text) => ({ lines: text.trimEnd().split('\n'), symbols: await symbolsOf('a.js', text) });
  const list = changes(await side(code), await side(code.replace('return x;', 'return x + 1;')));
  assert.deepEqual(list.filter((c) => c.status !== 'same').map((c) => [c.name, c.added, c.removed]), [['save', 1, 1]], '안쪽만 바뀌면 바깥 함수는 바뀐 것이 아니다');
});

test('test와 describe는 테스트로 묶는다', async () => {
  assert.deepEqual(await brief(`function help() {
  return 1;
}
test('더한다 (a+b)', async () => {
  const f = () => {
    help();
  };
});
describe('묶음', () => {
  it.skip('안쪽', () => {});
});
`, 'a.test.mjs'), [
    ['', 'help', 'fn', 1, 3], ['tests', '더한다 (a+b)', 'test', 4, 8], ['tests', '묶음', 'test', 9, 11], ['tests::묶음', '안쪽', 'test', 10, 10],
  ]);
});

test('시그니처는 본문 없이 한 줄로 뽑는다', async () => {
  const signatures = async (code) => (await symbolsOf('a.js', code)).map((s) => s.signature);
  assert.deepEqual(await signatures('export async function a(\n  b,\n  c,\n) { d }\nexport const e = async (f) => g;\nclass H extends I { j() {} }\n'),
    ['export async function a(b, c)', 'export const e = async (f) =>', 'class H extends I', 'j()']);
});

test('나눌 함수가 없거나 압축된 파일은 나누지 않는다', async () => {
  assert.deepEqual(await brief("const a = 1;\nrun(a);\n"), []);
  assert.deepEqual(await brief(`function a() {${'b();'.repeat(1000)}}\n`), []);
});
