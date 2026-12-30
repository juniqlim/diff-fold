// 웹에 올릴 폴더를 만든다: node site.js <폴더> <버전>
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [out, version] = process.argv.slice(2);
const here = (name) => new URL(name, import.meta.url);
// 버전마다 폴더를 나눠, 배포 직후 옛 파일과 새 파일이 섞이지 않게 한다
const code = join(out, version);
mkdirSync(code, { recursive: true });
for (const name of ['changes.js', 'compare.js', 'github.js', 'javascript.js', 'notes.js', 'routes.js', 'shared.js', 'symbols.js', 'view.js']) cpSync(here(name), join(code, name));
cpSync(here('source-web.js'), join(code, 'source.js'));
const modules = {
  'web-tree-sitter': 'web-tree-sitter/web-tree-sitter.js',
  'web-tree-sitter/web-tree-sitter.wasm': 'web-tree-sitter/web-tree-sitter.wasm',
  'tree-sitter-javascript/tree-sitter-javascript.wasm': 'tree-sitter-javascript/tree-sitter-javascript.wasm',
  'tree-sitter-rust/tree-sitter-rust.wasm': 'tree-sitter-rust/tree-sitter-rust.wasm',
};
const imports = {};
for (const [name, path] of Object.entries(modules)) {
  const file = path.split('/')[1];
  cpSync(here(`node_modules/${path}`), join(code, file));
  imports[name] = `./${version}/${file}`;
}
const html = readFileSync(here('index.html'), 'utf8')
  .replaceAll("from './", `from './${version}/`)
  .replace('<script type="module">', () => `<script type="importmap">${JSON.stringify({ imports })}</script>\n<script type="module">`);
writeFileSync(join(out, 'index.html'), html);
// /owner/repo로 열면 /?repo=owner/repo로 보낸다
writeFileSync(join(out, '404.html'), `<!DOCTYPE html>
<meta charset="utf-8">
<title>diff-fold</title>
<script>
const found = /^\\/([\\w.-]+\\/[\\w.-]+)\\/?$/.exec(location.pathname);
const query = new URLSearchParams(location.search);
if (found) query.set('repo', found[1]);
location.replace('/' + (found ? '?' + query : ''));
</script>
`);
