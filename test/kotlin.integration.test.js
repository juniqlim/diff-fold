import test from 'node:test';
import assert from 'node:assert/strict';
import { symbolsOf } from '../symbols.js';

const brief = async (code) => (await symbolsOf('a.kt', code)).map((s) => [s.group, s.name, s.kind, s.start + 1, s.end + 1]);

test('Kotlin의 타입과 함수, 상수를 뽑는다', async () => {
  const code = `package a

/** 문서 */
@Ann
data class A(val x: Int) : B() {
    val y = 1
    // 설명
    override fun go(a: Int): Int {
        return 1
    }
    fun one() = 2
    constructor(q: String) : this(1) { }
    companion object {
        fun of() = 1
    }
}
interface I {
    fun w()
}
enum class E {
    ONE, TWO;
    fun q() {}
}
object O {
    fun m() {}
}
class Empty(val a: Int)
fun String.ext(): Int { return 1 }
const val MAX = 3
typealias T = Int
`;
  assert.deepEqual(await brief(code), [
    ['A', 'A', 'class', 3, 16], ['A', 'go', 'fn', 7, 10], ['A', 'one', 'fn', 11, 11], ['A', 'constructor', 'fn', 12, 12],
    ['A::Companion', 'Companion', 'class', 13, 15], ['A::Companion', 'of', 'fn', 14, 14],
    ['I', 'I', 'interface', 17, 19], ['I', 'w', 'fn', 18, 18], ['E', 'E', 'enum', 20, 23], ['E', 'q', 'fn', 22, 22],
    ['O', 'O', 'class', 24, 26], ['O', 'm', 'fn', 25, 25], ['Empty', 'Empty', 'class', 27, 27],
    ['', 'ext', 'fn', 28, 28], ['', 'MAX', 'const', 29, 29], ['', 'T', 'type', 30, 30],
  ]);
  const signatures = (await symbolsOf('a.kt', code)).map((s) => s.signature);
  assert.deepEqual([signatures[0], signatures[1], signatures[2]], ['@Ann data class A(val x: Int) : B()', 'override fun go(a: Int): Int', 'fun one()']);
});

test('백틱 없이 쓴 한글 이름을 읽는다', async () => {
  assert.deepEqual(await brief('class ArticleTest {\n    @Test\n    fun 생성() {\n    }\n}\nfun 뒤() = 1'),
    [['tests::ArticleTest', 'ArticleTest', 'class', 1, 5], ['tests::ArticleTest', '생성', 'fn', 2, 4], ['', '뒤', 'fn', 6, 6]]);
});

test('@Test가 있는 클래스는 테스트로 묶는다', async () => {
  assert.deepEqual(await brief('internal class ATest {\n    @Test\n    fun `더하기 한다`() {\n        check { A("가") }.ok()\n    }\n}'),
    [['tests::ATest', 'ATest', 'class', 1, 6], ['tests::ATest', '더하기 한다', 'fn', 2, 5]]);
});

test('한 줄에 다 쓴 선언이 있어도 나눈다', async () => {
  const code = 'interface I { fun w() }\nenum class E { ONE, TWO; fun q() {} }\nobject O { fun m() { "a }".run { it } } }\nclass Z {\n    fun after() { }\n}\n';
  assert.deepEqual(await brief(code), [
    ['I', 'I', 'interface', 1, 1], ['I', 'w', 'fn', 1, 1], ['E', 'E', 'enum', 2, 2], ['E', 'q', 'fn', 2, 2],
    ['O', 'O', 'class', 3, 3], ['O', 'm', 'fn', 3, 3], ['Z', 'Z', 'class', 4, 6], ['Z', 'after', 'fn', 5, 5],
  ]);
  assert.deepEqual((await symbolsOf('a.kt', code)).map((s) => s.signature).slice(0, 2), ['interface I', 'fun w()']);
});
