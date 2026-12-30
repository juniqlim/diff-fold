import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { wasms } from '../symbols.js';

test('웹에 올릴 폴더에 필요한 파일이 빠짐없이 있다', async (t) => {
  const out = await mkdtemp(join(tmpdir(), 'diff-fold-site-'));
  t.after(() => rm(out, { recursive: true, maxRetries: 5 }));
  execFileSync(process.execPath, [fileURLToPath(new URL('../site.js', import.meta.url)), out, 'v1']);
  const html = readFileSync(join(out, 'index.html'), 'utf8');
  const map = JSON.parse(/<script type="importmap">(.*?)<\/script>/s.exec(html)[1]).imports;
  Object.values(map).forEach((path) => assert.ok(existsSync(join(out, path)), path));
  assert.ok(existsSync(join(out, '404.html')));

  const seen = new Set();
  const visit = (file, text) => {
    for (const [, name] of text.matchAll(/^(?:import|export) .*?from '([^']+)'/gm)) {
      if (Object.hasOwn(map, name)) continue;
      assert.match(name, /^\.\//, `${file}: 브라우저에 없는 ${name}`);
      const next = resolve(dirname(file), name);
      assert.ok(next.startsWith(join(out, 'v1')), '배포 때 옛 파일과 섞이지 않게 버전 폴더에서 읽는다');
      if (seen.has(next)) continue;
      seen.add(next);
      visit(next, readFileSync(next, 'utf8'));
    }
  };
  visit(join(out, 'index.html'), html);
  assert.ok(seen.has(join(out, 'v1', 'github.js')));
  for (const path of wasms) assert.ok(path.startsWith('./') ? existsSync(join(out, 'v1', path)) : Object.hasOwn(map, path), path);
});
