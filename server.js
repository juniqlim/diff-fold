#!/usr/bin/env node
import { createServer } from 'node:http';
import { readFileSync, realpathSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { compare, summary } from './compare.js';
import { openRepo } from './git.js';
import { supports } from './symbols.js';

const assets = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/view.js': ['view.js', 'text/javascript; charset=utf-8'],
};

export function createApp(repo) {
  const routes = {
    '/api/repo': () => ({ name: basename(repo.root), root: repo.root, commits: repo.commits(), works: repo.works().map(({ id, at, summary: text }) => ({ id, at, title: text.split('\n')[0] })) }),
    '/api/files': (query) => repo.files(query.get('base') ?? '').sort((a, b) => supports(b.path) - supports(a.path)),
    '/api/summary': (query) => ({ text: summary(repo, query.get('base') ?? '') }),
    '/api/changes': (query) => compare(repo, query.get('base') ?? '', query.get('file')),
  };

  return createServer(async (req, res) => {
    const send = (status, body, type = 'application/json; charset=utf-8') => {
      res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
      res.end(body);
    };
    // 다른 사이트가 도메인을 127.0.0.1로 돌려 코드를 읽어 가는 것을 막는다
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? '')) return send(403, '{"error":"Forbidden host"}');
    if (req.method !== 'GET') return send(405, '{"error":"Read only"}');
    const url = new URL(req.url, 'http://localhost');
    if (Object.hasOwn(assets, url.pathname)) {
      const [name, type] = assets[url.pathname];
      return send(200, readFileSync(new URL(name, import.meta.url)), type);
    }
    if (!Object.hasOwn(routes, url.pathname)) return send(404, '{"error":"Not found"}');
    try {
      send(200, JSON.stringify(await routes[url.pathname](url.searchParams)));
    } catch (e) {
      send(400, JSON.stringify({ error: e.message }));
    }
  });
}

// 그 포트에 이미 같은 저장소가 떠 있는지
async function serves(port, root) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/repo`, { signal: AbortSignal.timeout(1000) });
    return (await res.json()).root === root;
  } catch {
    return false;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const repo = openRepo(resolve(process.argv[2] ?? '.'));
  let port = Number(process.env.PORT ?? 4800);
  const server = createApp(repo);
  const announce = () => console.log(`http://127.0.0.1:${port}  (${repo.root})`);
  server.on('listening', announce);
  server.on('error', async (e) => {
    if (e.code === 'EADDRINUSE' && await serves(port, repo.root)) return announce();
    if (e.code !== 'EADDRINUSE' || process.env.PORT) throw e;
    server.listen(++port, '127.0.0.1');
  });
  server.listen(port, '127.0.0.1');
}
