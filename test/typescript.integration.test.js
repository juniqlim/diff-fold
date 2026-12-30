import test from 'node:test';
import assert from 'node:assert/strict';
import { symbolsOf } from '../symbols.js';

const brief = async (code, file) => (await symbolsOf(file, code)).map((s) => [s.group, s.name, s.kind, s.start + 1, s.end + 1]);

test('TypeScript의 타입 선언과 데코레이터가 붙은 메서드를 뽑는다', async () => {
  const code = `interface A {
  x: number;
}
export type T = string;
enum E { One }
export abstract class C<T> extends D {
  private x = 1;
  /** 문서 */
  @Get('/')
  go(a: string): void { }
  abstract no(): void;
  p = (): void => { };
}
declare function g(): void;
namespace N {
  export function h() { }
}
`;
  assert.deepEqual(await brief(code, 'a.ts'), [
    ['A', 'A', 'interface', 1, 3], ['', 'T', 'type', 4, 4], ['E', 'E', 'enum', 5, 5],
    ['C', 'C', 'class', 6, 13], ['C', 'go', 'fn', 8, 10], ['C', 'no', 'fn', 11, 11], ['C', 'p', 'fn', 12, 12],
    ['', 'g', 'fn', 14, 14], ['N', 'h', 'fn', 16, 16],
  ]);
  const signatures = (await symbolsOf('a.ts', code)).map((s) => s.signature);
  assert.deepEqual([signatures[0], signatures[3], signatures[4], signatures[5]],
    ['interface A', 'export abstract class C<T> extends D', 'go(a: string): void', 'abstract no(): void']);
});

test('tsx도 읽는다', async () => {
  assert.deepEqual(await brief('export const V = ({ a }: P) => {\n  const go = () => {\n    a();\n  };\n  return <b onClick={go}>x</b>;\n};\n', 'a.tsx'),
    [['V', 'V', 'fn', 1, 6], ['V', 'go', 'fn', 2, 4]]);
});
