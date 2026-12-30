import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openRepo } from '../git.js';
import { createApp } from '../server.js';

const script = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));
const note = (input, ...args) => spawnSync(process.execPath, [script('note.js'), ...args], { encoding: 'utf8', input });

async function repo(t) {
  const dir = await mkdtemp(join(tmpdir(), 'diff-fold-'));
  t.after(() => rm(dir, { recursive: true, maxRetries: 5 }));
  const git = (...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
  git('init', '-q');
  await writeFile(join(dir, 'a.rs'), 'fn a() {}\nfn b() {}\n');
  git('add', '.');
  git('commit', '-qm', 'first');
  await writeFile(join(dir, 'a.rs'), 'fn a() { 1 }\nfn b() {}\n');
  return { dir, git };
}
async function serve(t, dir) {
  const server = createApp(openRepo(dir));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return server.address().port;
}

test('바뀐 메서드를 보고 설명을 저장하면 서버가 함께 준다', async (t) => {
  const { dir, git } = await repo(t);
  const port = await serve(t, dir);
  const first = async () => (await (await fetch(`http://127.0.0.1:${port}/api/changes?base=&file=a.rs`)).json()).items[0].note;

  assert.equal(note('', 'list', dir).stdout, 'a.rs\ta\tchanged +1 -1\n');
  assert.equal(await first(), undefined);
  const saved = note('{"files":{"a.rs":{"a":"1을 돌려준다"}}}', 'save', dir);
  assert.equal(saved.status, 0, saved.stderr);
  assert.deepEqual(await first(), { text: '1을 돌려준다', stale: false });
  assert.equal(git('status', '--porcelain'), ' M a.rs\n', '설명은 변경에 섞이지 않는다');

  await writeFile(join(dir, 'a.rs'), 'fn a() { 2 }\nfn b() {}\n');
  assert.equal((await first()).stale, true);
  assert.match(note('', 'list', dir).stdout, /1을 돌려준다/);

  git('commit', '-qam', 'second');
  const base = git('log', '-1', '--format=%h').trim();
  assert.equal(note('{"files":{"a.rs":{"a":"2를 돌려준다"}}}', 'save', dir, base).status, 0, '커밋한 변경에도 쓴다');
});

test('틀린 이름이 섞이면 알리고 기존 설명을 그대로 둔다', async (t) => {
  const { dir } = await repo(t);
  note('{"files":{"a.rs":{"a":"처음"}}}', 'save', dir);
  for (const wrong of ['{"files":{"a.rs":{"a":"새로","typo":"x"}}}', '{"files":{"none.rs":{"a":"x"}}}', 'not json', '[]', '{"a.rs":{"a":"x"}}', '{"summary":" "}', '{"summary":3}']) {
    const result = note(wrong, 'save', dir);
    assert.equal(result.status, 1, wrong);
    assert.ok(result.stderr);
  }
  assert.match(note('', 'list', dir).stdout, /처음/);
});

test('같은 저장소를 이미 띄웠으면 새로 띄우지 않고 그 주소를 알린다', async (t) => {
  const { dir } = await repo(t);
  const port = await serve(t, dir);
  const again = spawn(process.execPath, [script('server.js'), dir], { env: { ...process.env, PORT: String(port) } });
  t.after(() => again.kill());
  let out = '';
  again.stdout.on('data', (d) => { out += d; });
  const [code] = await once(again, 'close', { signal: AbortSignal.timeout(5000) });
  assert.equal(code, 0);
  assert.match(out, new RegExp(`http://127\\.0\\.0\\.1:${port} `));
});

test('설명은 쓸 때와 같은 곳에서부터 비교할 때만 보인다', async (t) => {
  const { dir, git } = await repo(t);
  const port = await serve(t, dir);
  const summary = async (base = '') => (await (await fetch(`http://127.0.0.1:${port}/api/summary?base=${base}`)).json()).text;
  assert.equal(await summary(), null);
  assert.equal(note('{"summary":" 왜 했는지\\n결과 ","files":{"a.rs":{"a":"고침"}}}', 'save', dir).status, 0);
  assert.equal(await summary(), '왜 했는지\n결과');
  assert.match(note('', 'list', dir).stdout, /^summary\t왜 했는지 결과\n/);

  git('commit', '-qam', 'second');
  assert.equal(await summary(), null, '커밋 뒤의 새 작업에 옛 설명을 붙이지 않는다');
  assert.equal(await summary(git('log', '-1', '--format=%h').trim()), '왜 했는지\n결과');

  const [second, first] = git('log', '--format=%h').trim().split('\n');
  assert.match(note('', 'list', dir, second).stdout, /고침/);
  assert.doesNotMatch(note('', 'list', dir, first).stdout, /고침/, '다른 작업이 섞인 비교에는 메서드 설명도 붙이지 않는다');
});

test('작업마다 당시 코드와 설명이 쌓여, 커밋이 쌓인 뒤에도 그대로 볼 수 있다', async (t) => {
  const { dir, git } = await repo(t);
  const get = async (port, path) => (await fetch(`http://127.0.0.1:${port}${path}`)).json();
  const port = await serve(t, dir);
  await writeFile(join(dir, 'new.rs'), 'fn n() {}\n');
  const save = (text) => {
    const result = note(JSON.stringify({ summary: `${text}\n자세히`, files: { 'a.rs': { a: text } } }), 'save', dir);
    assert.equal(result.status, 0, result.stderr);
  };
  save('초안');
  save('첫 작업');
  assert.equal(git('status', '--porcelain'), ' M a.rs\n?? new.rs\n', '스테이징을 건드리지 않는다');
  git('add', '.');
  git('commit', '-qm', 'second');
  await writeFile(join(dir, 'a.rs'), 'fn a() { 3 }\nfn b() {}\n');
  save('둘째 작업');
  git('commit', '-qam', 'third');

  const { works } = await get(port, '/api/repo');
  assert.deepEqual(works.map((w) => w.title), ['둘째 작업', '첫 작업'], '같은 작업을 다시 저장하면 바꾸고, 새 작업은 쌓는다');
  const base = `work:${works[1].id}`;
  assert.deepEqual((await get(port, `/api/files?base=${base}`)).map((f) => [f.path, f.status]), [['a.rs', 'M'], ['new.rs', 'A']]);
  assert.equal((await get(port, `/api/summary?base=${base}`)).text, '첫 작업\n자세히');
  const { items, after } = await get(port, `/api/changes?base=${base}&file=a.rs`);
  assert.equal(after[0], 'fn a() { 1 }', '당시 코드가 나온다');
  assert.deepEqual(items[0].note, { text: '첫 작업', stale: false });
  assert.equal(note('{"summary":"x"}', 'save', dir, base).status, 1, '지난 작업에는 덮어쓰지 않는다');
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/files?base=work:zzz`)).status, 400);
});

test('워크트리에서 한 작업은 워크트리를 지워도 남고, 다른 워크트리의 작업을 덮지 않는다', async (t) => {
  const { dir, git } = await repo(t);
  note('{"summary":"원래 폴더"}', 'save', dir);
  const tree = `${dir}-tree`;
  git('worktree', 'add', '-q', '--detach', tree);
  t.after(() => rm(tree, { recursive: true, maxRetries: 5, force: true }));
  await writeFile(join(tree, 'a.rs'), 'fn a() { 9 }\nfn b() {}\n');
  assert.equal(note('{"summary":"워크트리"}', 'save', tree).status, 0);
  git('worktree', 'remove', '--force', tree);
  assert.deepEqual(openRepo(dir).works().map((w) => w.summary), ['워크트리', '원래 폴더']);
});

test('지난 커밋 하나에도 설명을 단다', async (t) => {
  const { dir, git } = await repo(t);
  git('commit', '-qam', 'second');
  await writeFile(join(dir, 'a.rs'), 'fn a() { 2 }\nfn b() {}\n');
  git('commit', '-qam', 'third');
  await writeFile(join(dir, 'new.rs'), 'fn n() {}\n');
  const [third, second, first] = git('log', '--format=%h').trim().split('\n');
  assert.equal(note('', 'list', dir, `commit:${second}`).stdout, 'a.rs\ta\tchanged +1 -1\n', '그 뒤의 변경은 섞이지 않는다');
  for (const id of [third, first, second]) {
    const result = note(JSON.stringify({ summary: id, files: { 'a.rs': { a: id } } }), 'save', dir, `commit:${id}`);
    assert.equal(result.status, 0, result.stderr);
  }
  const r = openRepo(dir);
  assert.deepEqual(new Set(r.works().map((w) => w.summary)), new Set([first, second, third]));
  const work = r.works().find((w) => w.summary === second);
  assert.equal(r.contents(`work:${work.id}`, 'a.rs').after, 'fn a() { 1 }\nfn b() {}\n');
  assert.equal(work.at, git('log', '-1', '--format=%cI', second).trim(), '목록에서 커밋한 때의 자리에 놓인다');
  assert.throws(() => r.files('commit:nope'), /Unknown commit/);
});

test('같은 1초 안에 글자 수 그대로 바뀐 파일도 바뀐 대로 보관한다', async (t) => {
  const { dir, git } = await repo(t);
  await new Promise((r) => setTimeout(r, 1050 - (Date.now() % 1000))); // 1초의 첫머리에 맞춘다
  await writeFile(join(dir, 'a.rs'), 'fn a() { 5 }\nfn b() {}\n');
  git('add', '.');
  await writeFile(join(dir, 'a.rs'), 'fn a() { 6 }\nfn b() {}\n');
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal(note('{"summary":"x"}', 'save', dir).status, 0);
  const r = openRepo(dir);
  assert.match(r.contents(`work:${r.works()[0].id}`, 'a.rs').after, /6/);
});
