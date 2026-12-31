import test from 'node:test';
import assert from 'node:assert/strict';
import { symbolsOf, tokensOf } from '../symbols.js';
import { signTokens } from '../view.js';

// 줄마다 '종류:글자'로 편다
const brief = async (file, code) => {
  const lines = code.split('\n');
  return (await tokensOf(file, code)).map((line, i) => line.map(([start, end, kind]) => `${kind}:${lines[i].slice(start, end)}`));
};
const has = async (file, code, expected) => {
  const found = (await brief(file, code)).flat();
  for (const token of expected) assert.ok(found.includes(token), `${file}: ${token} 없음 (${found.join(' | ')})`);
};

test('JavaScript 한 줄을 칠한다', async () => {
  assert.deepEqual(await brief('a.js', 'const a = go(1, "가"); // 끝'),
    [['keyword:const', 'function:go', 'number:1', 'string:"가"', 'comment:// 끝']]);
});

test('여러 줄에 걸친 주석은 줄마다 나눈다', async () => {
  assert.deepEqual(await brief('a.js', '/* 가\n\n  나 */ let a'), [['comment:/* 가'], [], ['comment:  나 */', 'keyword:let']]);
});

test('문자열 안에 끼운 코드는 코드로 칠한다', async () => {
  assert.deepEqual(await brief('a.js', '`a ${b.c(1)} d`'), [['string:`a ', 'function:c', 'number:1', 'string: d`']]);
  await has('a.py', 'f"a {g(1)} b"', ['string:f"a ', 'function:g', 'number:1', 'string: b"']);
  await has('a.kt', 'val s = "a ${g(1)} b"', ['string:"a ', 'function:g', 'number:1', 'string: b"']);
});

test('언어마다 키워드, 타입, 함수, 문자열, 숫자, 주석을 칠한다', async () => {
  await has('a.ts', 'class A { private go(x: string): B { return this.run(null, 1) } } // c',
    ['keyword:class', 'type:A', 'keyword:private', 'function:go', 'type:string', 'type:B', 'keyword:this', 'function:run', 'keyword:null', 'number:1', 'comment:// c']);
  await has('a.tsx', 'const a: number = 1', ['keyword:const', 'type:number', 'number:1']);
  await has('a.java', 'class A { int go(String s) { return b.run("x", true, 1.5); } } /* c */',
    ['keyword:class', 'type:A', 'type:int', 'function:go', 'type:String', 'function:run', 'string:"x"', 'keyword:true', 'number:1.5', 'comment:/* c */']);
  await has('a.py', 'class A:\n  def go(self, x: int):\n    return b.run("x", None, 1) # c',
    ['keyword:class', 'type:A', 'keyword:def', 'function:go', 'type:int', 'function:run', 'string:"x"', 'keyword:None', 'number:1', 'comment:# c']);
  await has('a.rs', 'pub fn go(x: &mut A) -> i32 { a::run("x"); x.at(\'c\', true); println!("y"); 1 } // c',
    ['keyword:pub', 'keyword:fn', 'function:go', 'keyword:mut', 'type:A', 'type:i32', 'function:run', 'string:"x"', 'function:at', "string:'c'", 'keyword:true', 'function:println', 'number:1', 'comment:// c']);
  await has('a.kt', 'data class A(val x: Int) {\n  override fun go(): B? { return b.run("x", null, 1, 1.5f) } // c\n}',
    ['keyword:data', 'keyword:class', 'type:A', 'keyword:val', 'type:Int', 'keyword:override', 'keyword:fun', 'function:go', 'type:B', 'function:run', 'string:"x"', 'keyword:null', 'number:1', 'number:1.5f', 'comment:// c']);
});

test('모르는 파일은 칠하지 않는다', async () => {
  assert.deepEqual(await tokensOf('a.txt', 'const a'), []);
});

test('여러 줄 시그니처와 앞에 주석이 붙은 시그니처도 칠한다', async () => {
  for (const [file, code, expected] of [
    ['a.js', '// go\nexport function go(\n  a = 1,\n) {}\n', ['keyword:export', 'keyword:function', 'function:go', 'number:1']],
    ['a.rs', '/// go\npub fn go(\n  a: A,\n) -> B {}\n', ['keyword:pub', 'keyword:fn', 'function:go', 'type:A', 'type:B']],
    ['a.kt', '/** go */\nfun go(\n  a: A,\n): B { return a }\n', ['keyword:fun', 'function:go', 'type:A', 'type:B']],
  ]) {
    const [symbol] = await symbolsOf(file, code);
    const tokens = signTokens(symbol.signature, code.split('\n'), await tokensOf(file, code), symbol.at);
    assert.deepEqual(tokens.map(([start, end, kind]) => `${kind}:${symbol.signature.slice(start, end)}`), expected);
  }
});

test('변수에 담은 함수의 이름도 함수로 칠한다', async () => {
  assert.deepEqual(await brief('a.js', 'const go = () => 1;'), [['keyword:const', 'function:go', 'number:1']]);
  assert.deepEqual(await brief('a.js', 'const a = 1;'), [['keyword:const', 'number:1']]);
});
