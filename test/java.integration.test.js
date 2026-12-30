import test from 'node:test';
import assert from 'node:assert/strict';
import { symbolsOf } from '../symbols.js';

const brief = async (code) => (await symbolsOf('A.java', code)).map((s) => [s.group, s.name, s.kind, s.start + 1, s.end + 1]);

test('Java의 타입과 메서드, 생성자를 뽑는다', async () => {
  const code = `package a;
import b.C;

/** 문서 */
@Ann
public class A<T> extends B {
  private int c = 1; // 필드
  static { x(); }
  A(int x) { }
  // 설명
  @Get("/")
  public <T> int go(
      String a) throws E {
    return 1;
  }
  int go() { return 2; }
  enum K { ONE; void q() { } }
}
interface I { void w(); }
record R(int a) { R { } }
`;
  assert.deepEqual(await brief(code), [
    ['A', 'A', 'class', 4, 18], ['A', 'A', 'fn', 9, 9], ['A', 'go', 'fn', 10, 15], ['A', 'go', 'fn', 16, 16],
    ['A::K', 'K', 'enum', 17, 17], ['A::K', 'q', 'fn', 17, 17],
    ['I', 'I', 'interface', 19, 19], ['I', 'w', 'fn', 19, 19], ['R', 'R', 'class', 20, 20], ['R', 'R', 'fn', 20, 20],
  ]);
  const signatures = (await symbolsOf('A.java', code)).map((s) => s.signature);
  assert.deepEqual([signatures[0], signatures[2]], ['@Ann public class A<T> extends B', '@Get("/") public <T> int go(String a) throws E']);
});

test('@Test가 있는 클래스는 테스트로 묶는다', async () => {
  assert.deepEqual(await brief('class ATest {\n  @Test\n  void 더한다() { }\n  void help() { }\n}\n'),
    [['tests::ATest', 'ATest', 'class', 1, 5], ['tests::ATest', '더한다', 'fn', 2, 3], ['tests::ATest', 'help', 'fn', 4, 4]]);
});
