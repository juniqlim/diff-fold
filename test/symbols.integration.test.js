import test from 'node:test';
import assert from 'node:assert/strict';
import { symbolsOf } from '../symbols.js';

const code = `use std::fmt;

/// 탭 하나
#[derive(Debug)]
pub struct Tab { id: u32 }

impl Tab {
    /// 만든다
    pub fn new() -> Self {
        Tab { id: 1 }
    }
    fn close(&self) {}
}

impl fmt::Display for Tab {
    fn fmt(&self) {}
}

impl<T> From<Vec<T>> for Tab {
    fn from(v: Vec<T>) -> Self { todo!() }
}

trait Draw {
    fn draw(&self);
    fn size(&self) -> u32 { 1 }
}

const MAX: u32 = 3;

#[cfg(test)]
mod tests {
    #[test]
    fn works() {}
}
`;

test('Rust 코드에서 묶음과 이름, 줄 범위를 뽑는다', async () => {
  const list = (await symbolsOf('a.rs', code)).map((s) => [s.group, s.name, s.kind, s.start + 1, s.end + 1]);
  assert.deepEqual(list, [
    ['Tab', 'Tab', 'struct', 3, 5],
    ['Tab', 'new', 'fn', 8, 11],
    ['Tab', 'close', 'fn', 12, 12],
    ['fmt::Display for Tab', 'fmt', 'fn', 16, 16],
    ['From<Vec<T>> for Tab', 'from', 'fn', 20, 20],
    ['Draw', 'draw', 'fn', 24, 24],
    ['Draw', 'size', 'fn', 25, 25],
    ['', 'MAX', 'const', 28, 28],
    ['tests', 'works', 'fn', 32, 33],
  ]);
});

test('지원하지 않는 파일은 구조가 없다', async () => {
  assert.deepEqual(await symbolsOf('a.txt', 'hello'), []);
});

test('접어도 보이도록 시그니처를 한 줄로 뽑고 본문과 나눈다', async () => {
  const list = await symbolsOf('a.rs', `/// 문서
#[inline]
pub fn refit(
    tabs: &mut Tabs,
    height: f32,
) -> u16 {
    1
}
pub struct Tab { id: u32 }
const MAX: u32 = 3;
trait T { fn draw(&self); }
`);
  assert.deepEqual(list.map((s) => [s.signature, s.body]), [
    ['pub fn refit(tabs: &mut Tabs, height: f32) -> u16', '{\n    1\n}'],
    ['pub struct Tab', '{ id: u32 }'],
    ['const MAX: u32 = 3;', ''],
    ['fn draw(&self);', ''],
  ]);
});
