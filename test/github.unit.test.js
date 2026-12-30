import test from 'node:test';
import assert from 'node:assert/strict';
import { openGithub } from '../github.js';

const [A, B, C, ALL] = ['a', 'b', 'c', 'd'].map((x) => x.repeat(40));
const API = 'https://api.github.com/repos/me/it';
const RAW = 'https://raw.githubusercontent.com/me/it';
const work = { id: 'abc123', at: '2026-01-01T00:00:00Z', summary: '제목\n자세히', from: A, to: B, files: { 'a.rs': { a: { text: '설명', mark: '' } } } };
const pages = {
  [`${API}/git/ref/diff-fold/all`]: { object: { sha: ALL } },
  [`${RAW}/${ALL}/works.json`]: JSON.stringify([work, { id: 'bad', summary: 3 }]),
  [`${API}/commits?per_page=50`]: [
    { sha: C, commit: { message: 'third\n\nbody' }, parents: [{ sha: B }] },
    { sha: B, commit: { message: 'second' }, parents: [{ sha: A }] },
    { sha: A, commit: { message: 'first' }, parents: [] },
  ],
  [`${API}/compare/${A}...${B}?per_page=100`]: { files: [
    { filename: 'new name.rs', previous_filename: 'old.rs', status: 'renamed' }, { filename: 'a.rs', status: 'modified' }, { filename: 'z.rs', status: 'removed' }] },
  [`${API}/git/trees/${A}?recursive=1`]: { tree: [{ path: 'src', type: 'tree', sha: '1' }, { path: 'src/x.rs', type: 'blob', sha: '2' }] },
  [`${RAW}/${A}/a.rs`]: 'old', [`${RAW}/${B}/a.rs`]: 'new', [`${RAW}/${A}/old.rs`]: 'moved', [`${RAW}/${B}/new%20name.rs`]: 'moved!', [`${RAW}/${A}/z.rs`]: 'gone',
};
function open(extra = {}) {
  const asked = [];
  const all = { ...pages, ...extra };
  const repo = openGithub('me/it', async (url) => {
    asked.push(url);
    const body = all[url];
    if (body instanceof Response) return body;
    return body === undefined ? new Response('', { status: 404 }) : new Response(typeof body === 'string' ? body : JSON.stringify(body));
  });
  return { repo, asked };
}

test('올린 설명을 읽고, 모양이 틀린 것은 건너뛴다', async () => {
  const { repo } = open();
  assert.deepEqual((await repo.works()).map((w) => w.id), ['abc123']);
  assert.deepEqual(await open({ [`${API}/git/ref/diff-fold/all`]: undefined }).repo.works(), []);
});

test('작업의 바뀐 파일과 이전/이후 코드를 읽는다', async () => {
  const { repo, asked } = open();
  const base = 'work:abc123';
  assert.deepEqual(await repo.files(base), [
    { path: 'a.rs', status: 'M' }, { path: 'new name.rs', status: 'R', old: 'old.rs' }, { path: 'z.rs', status: 'D' }]);
  assert.deepEqual(await repo.contents(base, 'a.rs'), { before: 'old', after: 'new' });
  assert.deepEqual(await repo.contents(base, 'new name.rs'), { before: 'moved', after: 'moved!' });
  assert.deepEqual(await repo.contents(base, 'z.rs'), { before: 'gone', after: '' });
  assert.equal(new Set(asked).size, asked.length, '같은 것을 두 번 묻지 않는다');
  assert.ok(asked.filter((u) => u.startsWith(API)).length <= 2, '횟수가 제한된 주소는 아낀다');
  await assert.rejects(async () => repo.files('work:dead'), /Unknown work/);
});

test('커밋 하나를 보고, 그 커밋의 설명이 있으면 찾는다', async () => {
  const { repo } = open();
  assert.deepEqual((await repo.commits())[0], { id: C.slice(0, 7), subject: 'third' });
  assert.equal((await repo.workFor(`commit:${B.slice(0, 7)}`)).id, 'abc123');
  assert.equal(await repo.workFor(`commit:${C.slice(0, 7)}`), undefined);
  assert.deepEqual(await repo.files(`commit:${A.slice(0, 7)}`), [{ path: 'src/x.rs', status: 'A' }], '첫 커밋은 모두 새 파일이다');
});

test('파일이 너무 많아 잘린 비교는 전체 목록을 맞대어 찾는다', async () => {
  const { repo } = open({
    [`${API}/compare/${A}...${B}?per_page=100`]: { files: Array.from({ length: 300 }, (_, i) => ({ filename: `${i}`, status: 'added' })) },
    [`${API}/git/trees/${B}?recursive=1`]: { tree: [{ path: 'src/x.rs', type: 'blob', sha: '3' }, { path: 'n', type: 'blob', sha: '4' }] },
  });
  assert.deepEqual(await repo.files('work:abc123'), [{ path: 'n', status: 'A' }, { path: 'src/x.rs', status: 'M' }]);
});

test('볼 수 없으면 이유를 알린다', async () => {
  await assert.rejects(open({ [`${API}/commits?per_page=50`]: undefined }).repo.commits(), /public/);
  const limited = new Response('', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1700000000' } });
  await assert.rejects(open({ [`${API}/commits?per_page=50`]: limited }).repo.commits(), /limit/);
  assert.throws(() => openGithub('../x/y'), /owner\/repo/);
});

test('파일 하나를 최신 커밋에서 읽는다', async () => {
  const { repo } = open({ [`${RAW}/${C}/src/x.rs`]: 'now' });
  assert.deepEqual(await repo.files('read:src/x.rs'), [{ path: 'src/x.rs', status: 'A' }]);
  assert.deepEqual(await repo.contents('read:src/x.rs', 'src/x.rs'), { before: '', after: 'now' });
  assert.equal(await repo.workFor('read:src/x.rs'), undefined);
  await assert.rejects(repo.contents('read:nope.rs', 'nope.rs'), /No such file/);
});
