import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compare } from '../compare.js';
import { openRepo } from '../git.js';

const script = fileURLToPath(new URL('../note.js', import.meta.url));
const note = (input, ...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', input });
const gitIn = (dir) => (...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

async function setup(t) {
  const top = await mkdtemp(join(tmpdir(), 'diff-fold-'));
  t.after(() => rm(top, { recursive: true, maxRetries: 5 }));
  const [remote, mine, other] = ['remote.git', 'mine', 'other'].map((n) => join(top, n));
  gitIn(top)('init', '-q', '--bare', '-b', 'main', remote);
  gitIn(top)('init', '-q', '-b', 'main', mine);
  const git = gitIn(mine);
  git('remote', 'add', 'origin', remote);
  await writeFile(join(mine, 'a.rs'), 'fn a() {}\n');
  git('add', '.');
  git('commit', '-qm', 'first');
  git('push', '-q', '-u', 'origin', 'main');
  await writeFile(join(mine, 'a.rs'), 'fn a() { 1 }\n');
  await writeFile(join(mine, 'private.txt'), 'PRIVATE');
  const saved = note('{"summary":"고침","files":{"a.rs":{"a":"1을 돌려준다"}}}', 'save', mine);
  assert.equal(saved.status, 0, saved.stderr);
  return { top, remote, mine, other, git };
}

test('푸시한 작업의 설명을 올리면 다른 곳에서 받아 본다', async (t) => {
  const { top, remote, mine, other, git } = await setup(t);
  git('commit', '-qam', 'second');
  git('push', '-q');
  await writeFile(join(mine, 'a.rs'), 'fn a() { 2 }\n');
  git('commit', '-qam', 'third');
  git('push', '-q');
  const shared = note('', 'share', mine);
  assert.equal(shared.status, 0, shared.stderr);

  const all = gitIn(remote)('cat-file', '--batch-all-objects', '--batch');
  assert.doesNotMatch(all, /PRIVATE|private\.txt/, '커밋하지 않은 파일은 올라가지 않는다');
  assert.ok(!all.includes(mine), '내 컴퓨터의 경로는 올라가지 않는다');

  const listed = JSON.parse(gitIn(remote)('show', 'refs/diff-fold/all:works.json'));
  assert.deepEqual(listed.map((w) => w.summary), ['고침'], '웹에서 한 번에 읽도록 묶어 둔다');
  assert.doesNotMatch(gitIn(remote)('log', '-1', '--format=%an %ae %cn %ce', 'refs/diff-fold/all'), /t@t/);

  gitIn(top)('clone', '-q', remote, other);
  assert.deepEqual(openRepo(other).works(), []);
  const fetched = note('', 'fetch', other);
  assert.equal(fetched.status, 0, fetched.stderr);
  const repo = openRepo(other);
  const [work] = repo.works();
  assert.equal(work.summary, '고침');
  const base = `work:${work.id}`;
  assert.deepEqual(repo.files(base), [{ path: 'a.rs', status: 'M' }]);
  const { items, after } = await compare(repo, base, 'a.rs');
  assert.deepEqual(after, ['fn a() { 1 }'], '그 작업이 커밋된 때의 코드다');
  assert.deepEqual(items[0].note, { text: '1을 돌려준다', stale: false });

  await writeFile(join(other, 'a.rs'), 'fn a() { 3 }\n');
  assert.equal(note('{"summary":"남의 것"}', 'save', other).status, 0);
  gitIn(other)('commit', '-qam', 'fourth');
  gitIn(other)('push', '-q');
  assert.equal(note('', 'share', other).status, 0);
  assert.equal(JSON.parse(gitIn(remote)('show', 'refs/diff-fold/all:works.json')).length, 2, '다른 곳에서 올린 것을 지우지 않는다');

  note('', 'fetch', mine);
  assert.equal(openRepo(mine).works().length, 2, '내 것을 받아도 두 번 나오지 않는다');
});

test('커밋하거나 푸시하지 않은 작업은 올리지 않는다', async (t) => {
  const { remote, mine, git } = await setup(t);
  const refs = () => gitIn(remote)('for-each-ref', '--format=%(refname)').trim();
  assert.match(note('', 'share', mine).stderr, /[Cc]ommit/);
  git('commit', '-qam', 'second');
  assert.match(note('', 'share', mine).stderr, /[Pp]ush/);
  assert.equal(refs(), 'refs/heads/main');
});

test('받은 설명은 커밋에서 코드를 찾아 보여준다', async (t) => {
  const { mine, git } = await setup(t);
  git('commit', '-qam', 'second');
  const [to, from] = git('log', '--format=%H').trim().split('\n');
  const file = join(mine, 'shared.json');
  await writeFile(file, JSON.stringify({ at: '2020-01-01T00:00:00Z', summary: '받은 것', from, to, files: { 'a.rs': { a: { text: '설명', mark: '' } } } }));
  git('update-ref', 'refs/diff-fold/abc123/note', git('hash-object', '-w', file).trim());
  const repo = openRepo(mine);
  assert.deepEqual(repo.works().map((w) => w.summary), ['고침', '받은 것']);
  assert.deepEqual(repo.files('work:abc123'), [{ path: 'a.rs', status: 'M' }]);
  const { items, after } = await compare(repo, 'work:abc123', 'a.rs');
  assert.deepEqual(after, ['fn a() { 1 }']);
  assert.equal(items[0].note.text, '설명');
});

test('받은 설명의 모양이 틀리면 건너뛴다', async (t) => {
  const { mine, git } = await setup(t);
  const bad = join(mine, 'bad.json');
  for (const [i, text] of ['nope', 'null', '{"summary":3,"files":{},"from":"a","to":"b"}', '{"summary":"x","files":{"a.rs":null},"from":"--x","to":"HEAD"}'].entries()) {
    await writeFile(bad, text);
    git('update-ref', `refs/diff-fold/bad${i}/note`, git('hash-object', '-w', bad).trim());
  }
  assert.equal(openRepo(mine).works().length, 1);
});
