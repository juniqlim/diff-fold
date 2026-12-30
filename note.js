#!/usr/bin/env node
// 에이전트가 바뀐 메서드마다 설명을 달 때 쓴다
//   note.js list <repo> [base]           바뀐 메서드의 이름을 본다. base가 commit:<id>면 그 커밋만 본다
//   note.js save <repo> [base] < json    { summary: 작업 전체 설명, files: { 파일: { 이름: 설명 } } }. 같은 곳에서 시작한 작업이면 이전 설명을 바꾸고, 아니면 쌓는다
//   note.js works <repo>                 설명을 단 작업의 id를 본다
//   note.js share <repo> <id>|all        이미 푸시한 작업의 설명을 origin에 올린다. id가 없으면 가장 최근 작업이다
//   note.js fetch <repo>                 origin에 올라온 설명을 받는다
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compare, summary } from './compare.js';
import { openRepo } from './git.js';
import { isChanged, stamp, targets } from './notes.js';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

async function list(repo, base) {
  const whole = await summary(repo, base);
  if (whole) console.log(`summary\t${whole.replace(/\s+/g, ' ')}`);
  for (const { path } of repo.files(base)) {
    const { items, groups } = await compare(repo, base, path);
    for (const [id, found] of targets(items)) {
      if (!isChanged(found)) continue;
      const whole = id === found[0].group;
      const note = whole ? groups[id] : found[0].note;
      const sum = (key) => found.reduce((n, i) => n + i[key], 0);
      const old = note ? [`${note.stale ? '(stale) ' : ''}${note.text.replace(/\n/g, ' / ')}`] : [];
      console.log([path, id, `${whole ? 'type' : found[0].status} +${sum('added')} -${sum('removed')}`, ...old].join('\t'));
    }
  }
}

async function save(repo, base) {
  const input = JSON.parse(readFileSync(0, 'utf8'));
  const { summary: whole, files = {}, ...unknown } = isObject(input) ? input : { input };
  if (Object.keys(unknown).length || !isObject(files) || !Object.values(files).every(isObject)) {
    throw new Error('Expected { summary: text, files: { file: { method: note } } }');
  }
  if (whole !== undefined && (typeof whole !== 'string' || !whole.trim())) throw new Error('Empty summary');
  const notes = { summary: whole?.trim() ?? '', files: {} };
  for (const [path, texts] of Object.entries(files)) {
    const { items, after } = await compare(repo, base, path);
    notes.files[path] = await stamp(texts, items, after);
  }
  repo.saveWork(base, notes); // 전부 맞을 때만 쓴다
}

function works(repo) {
  for (const { id, summary: text } of repo.works()) console.log(`${id}\t${text.split('\n')[0]}`);
}

function share(repo, id) {
  const ids = repo.share(id === 'all' ? null : [id || repo.ownWorks()[0]?.id]);
  console.log(`Shared ${ids.length}`);
}

function fetch(repo) {
  repo.fetch();
  works(repo);
}

try {
  const [command, dir, base = ''] = process.argv.slice(2);
  const run = { list, save, works, share, fetch }[command];
  if (!run || !dir) throw new Error('Usage: note.js list|save|works|share|fetch <repo> [base or id]');
  await run(openRepo(resolve(dir)), base);
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
