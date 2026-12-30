import test from 'node:test';
import assert from 'node:assert/strict';
import { symbolsOf } from '../symbols.js';

const brief = async (code) => (await symbolsOf('a.py', code)).map((s) => [s.group, s.name, s.kind, s.start + 1, s.end + 1]);

test('Python의 함수와 클래스, 상수를 뽑는다', async () => {
  const code = `import x
MAX = 3
y: int = 2

# 설명
@dec
def f(a,
      *b) -> int:
    """문서"""
    def g():
        return 1

    return g()


class A(B):
    z = 1

    @property
    def p(self): return 1

    async def q(self):
        def one(): return 1
        pass

    class Meta:
        ordering = []

if x:
    def r():
        pass
run()
`;
  assert.deepEqual(await brief(code), [
    ['', 'MAX', 'const', 2, 2], ['', 'y', 'const', 3, 3],
    ['f', 'f', 'fn', 5, 13], ['f', 'g', 'fn', 10, 11],
    ['A', 'A', 'class', 16, 27], ['A', 'p', 'fn', 19, 20], ['A', 'q', 'fn', 22, 24], ['A::Meta', 'Meta', 'class', 26, 27],
    ['', 'r', 'fn', 30, 31],
  ]);
  const signatures = (await symbolsOf('a.py', code)).map((s) => s.signature);
  assert.deepEqual([signatures[2], signatures[4]], ['@dec def f(a, *b) -> int:', 'class A(B):']);
});

test('test_ 함수와 Test 클래스는 테스트로 묶는다', async () => {
  assert.deepEqual(await brief('def test_a():\n    pass\nclass TestB(TestCase):\n    def test_c(self): pass\nclass CTests(TestCase):\n    def test_d(self): pass\ndef testify(): pass\n'), [
    ['tests', 'test_a', 'fn', 1, 2], ['tests::TestB', 'TestB', 'class', 3, 4], ['tests::TestB', 'test_c', 'fn', 4, 4],
    ['tests::CTests', 'CTests', 'class', 5, 6], ['tests::CTests', 'test_d', 'fn', 6, 6], ['', 'testify', 'fn', 7, 7],
  ]);
});

test('나눌 함수가 없는 스크립트는 나누지 않는다', async () => {
  assert.deepEqual(await brief('a = 1\nprint(a)\n'), []);
});
