import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo } from '../git.js';
import { createApp } from '../server.js';

async function repo(t) {
  const dir = await mkdtemp(join(tmpdir(), 'diff-fold-'));
  t.after(() => rm(dir, { recursive: true, maxRetries: 5 }));
  const git = (...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
  const write = (name, text) => writeFile(join(dir, name), text);
  git('init', '-q');
  await mkdir(join(dir, 'src'));
  await write('src/a.rs', 'fn a() {}\nfn b() {}\n');
  await write('gone.rs', 'fn gone() {}\n');
  await write('이름 있음.txt', 'hello\nworld\nfoo\nbar\n');
  git('add', '.');
  git('commit', '-qm', 'first');
  return { dir, git, write };
}

test('커밋 안 한 변경을 새 파일, 삭제, 이름 변경까지 찾는다', async (t) => {
  const { dir, git, write } = await repo(t);
  const r = openRepo(join(dir, 'src'));
  assert.deepEqual(r.files(''), []);
  await write('src/a.rs', 'fn a() { 1 }\nfn b() {}\n');
  await write('new.rs', 'fn n() {}\n');
  await rm(join(dir, 'gone.rs'));
  await rename(join(dir, '이름 있음.txt'), join(dir, '새 이름.txt'));
  git('add', '-A', '새 이름.txt', '이름 있음.txt');
  assert.deepEqual(r.files(''), [
    { path: 'gone.rs', status: 'D' },
    { path: 'new.rs', status: 'A' },
    { path: 'src/a.rs', status: 'M' },
    { path: '새 이름.txt', status: 'R', old: '이름 있음.txt' },
  ]);
  assert.deepEqual(r.contents('', 'src/a.rs'), { before: 'fn a() {}\nfn b() {}\n', after: 'fn a() { 1 }\nfn b() {}\n' });
  assert.equal(r.contents('', '새 이름.txt').before, 'hello\nworld\nfoo\nbar\n');
  assert.equal(r.contents('', 'gone.rs').after, '');
  assert.throws(() => r.contents('', '../secret'), /Not a changed file/);
});

test('고른 커밋부터 지금까지를 본다', async (t) => {
  const { dir, git, write } = await repo(t);
  const r = openRepo(dir);
  await write('src/a.rs', 'fn a() { 2 }\n');
  git('commit', '-qam', 'second');
  const [second, first] = r.commits();
  assert.equal(second.subject, 'second');
  assert.deepEqual(r.files(''), []);
  assert.deepEqual(r.files(second.id), [{ path: 'src/a.rs', status: 'M' }]);
  assert.equal(r.files(first.id).length, 3, '첫 커밋도 고를 수 있다');
  assert.throws(() => r.files('--output=x'), /Unknown commit/);
});

test('커밋이 없는 저장소도 연다', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'diff-fold-'));
  t.after(() => rm(dir, { recursive: true, maxRetries: 5 }));
  execFileSync('git', ['-C', dir, 'init', '-q']);
  await writeFile(join(dir, 'a.rs'), 'fn a() {}\n');
  const r = openRepo(dir);
  assert.deepEqual(r.commits(), []);
  assert.deepEqual(r.files(''), [{ path: 'a.rs', status: 'A' }]);
});

test('서버가 파일 목록과 메서드별 변경을 준다', async (t) => {
  const { dir, write } = await repo(t);
  await write('src/a.rs', 'fn a() { 1 }\nfn b() {}\n');
  await write('bin.dat', 'a\0b');
  const server = createApp(openRepo(dir));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const get = async (path) => (await fetch(url + path)).json();

  assert.match(await (await fetch(url)).text(), /<html/);
  assert.equal((await fetch(`${url}/view.js`)).status, 200);
  assert.equal((await fetch(`${url}/package.json`)).status, 404);
  assert.deepEqual((await get('/api/files?base=')).map((f) => f.path), ['src/a.rs', 'bin.dat'], '구조를 볼 수 있는 코드가 먼저다');
  const { items, after } = await get('/api/changes?base=&file=src/a.rs');
  assert.deepEqual(items.map((i) => [i.name, i.status]), [['a', 'changed'], ['b', 'same']]);
  assert.equal(after[0], 'fn a() { 1 }');
  assert.equal((await get('/api/changes?base=&file=bin.dat')).binary, true);
  assert.equal((await fetch(`${url}/api/changes?base=&file=gone.rs`)).status, 400);
});

test('바뀌지 않은 파일도 하나 골라 읽는다', async (t) => {
  const { dir, write } = await repo(t);
  const r = openRepo(dir);
  assert.deepEqual(r.files('read:./src/a.rs'), [{ path: 'src/a.rs', status: 'A' }]);
  assert.deepEqual(r.contents('read:src/a.rs', 'src/a.rs'), { before: '', after: 'fn a() {}\nfn b() {}\n' });
  assert.deepEqual(r.files(`read:${r.root}/src/a.rs`).map((f) => f.path), ['src/a.rs'], '전체 경로로도 고른다');
  assert.equal(r.workFor('read:src/a.rs'), undefined);
  await symlink(tmpdir(), join(dir, 'out'));
  await write('src/late.rs', 'fn late() {}\n');
  assert.equal(r.contents('read:src/late.rs', 'src/late.rs').after, 'fn late() {}\n');
  for (const path of ['../x', '/etc/hosts', '.git/config', 'src', 'nope.rs', 'out/x']) assert.throws(() => r.files(`read:${path}`), /No such file/, path);
  assert.throws(() => r.saveWork('read:src/a.rs', { summary: '', files: {} }), /Cannot/);
});
