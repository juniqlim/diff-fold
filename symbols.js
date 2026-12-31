import { java, kotlin } from './classes.js';
import { highlight } from './highlight.js';
import { javascript } from './javascript.js';
import { markdown } from './markdown.js';
import { python } from './python.js';
import { parts } from './syntax.js';
import { Language, Parser } from 'web-tree-sitter';

// node:path는 브라우저에 없다
const extname = (path) => /[^/](\.[^./]*)$/.exec(path)?.[1] ?? '';

const rustKinds = {
  function_item: 'fn', function_signature_item: 'fn', struct_item: 'struct', enum_item: 'enum', union_item: 'union',
  const_item: 'const', static_item: 'static', type_item: 'type', macro_definition: 'macro',
};
// 여러 줄로 쓴 인자도 접힌 한 줄에서 비교할 수 있게 편다
const oneLine = (text) => text.replace(/\s+/g, ' ').replace(/([([]) /g, '$1').replace(/,? ([)\]])/g, '$1').trim();
const field = (node, name) => node.childForFieldName(name)?.text;

function rust(root) {
  const list = [];
  const walk = (parent, path) => {
    let lead = null; // 바로 위에 붙은 주석과 속성은 그 메서드에 넣는다
    for (const node of parent.namedChildren) {
      if (node.type === 'line_comment' || node.type === 'block_comment' || node.type === 'attribute_item') {
        lead ??= node;
        continue;
      }
      const first = lead ?? node;
      lead = null;
      const kind = rustKinds[node.type];
      const body = node.childForFieldName('body');
      const name = field(node, 'name');
      const at = (label) => [path, label].filter(Boolean).join('::');
      if (kind) {
        const own = ['struct', 'enum', 'union'].includes(kind); // 타입 정의는 그 타입의 메서드와 묶는다
        list.push({
          group: own ? at(name) : path, name, kind, start: first.startPosition.row, end: node.endPosition.row,
          ...parts(node, body),
        });
      } else if (node.type === 'mod_item' && body) walk(body, at(name));
      else if (node.type === 'trait_item') walk(body, at(name));
      else if (node.type === 'impl_item' && body) {
        const trait = field(node, 'trait');
        const type = trait ? field(node, 'type') : field(node, 'type').replace(/<.*/s, '');
        walk(body, at(trait ? `${trait} for ${type}` : type));
      }
    }
  };
  walk(root, '');
  return list;
}

const js = { wasm: 'tree-sitter-javascript/tree-sitter-javascript.wasm', extract: javascript };
const python3 = { wasm: 'tree-sitter-python/tree-sitter-python.wasm', extract: python };
const kotlins = {
  wasm: './vendor/tree-sitter-kotlin/tree-sitter-kotlin.wasm', extract: kotlin,
  // 코틀린 파서는 "{ fun a() }"처럼 한 줄에 닫는 선언을 틀리게 읽는다. 글자 위치가 밀리지 않게 빈칸을 ;로 바꾼다
  repair: (text) => text.replace(/(?<=[^\s{])[ \t](?=\})/g, ';'),
};
const languages = {
  '.kt': kotlins,
  '.kts': kotlins,
  '.py': python3,
  '.pyi': python3,
  '.java': { wasm: 'tree-sitter-java/tree-sitter-java.wasm', extract: java },
  '.rs': { wasm: 'tree-sitter-rust/tree-sitter-rust.wasm', extract: rust },
  ...Object.fromEntries(['.ts', '.mts', '.cts'].map((ext) => [ext, { wasm: 'tree-sitter-typescript/tree-sitter-typescript.wasm', extract: javascript }])),
  '.tsx': { wasm: 'tree-sitter-typescript/tree-sitter-tsx.wasm', extract: javascript },
  ...Object.fromEntries(['.js', '.mjs', '.cjs', '.jsx'].map((ext) => [ext, js])),
};
export const wasms = [...new Set(Object.values(languages).map((l) => l.wasm))];
const parsers = new Map();

async function parserFor(ext) {
  if (!parsers.has(ext)) {
    parsers.set(ext, (async () => {
      await Parser.init();
      const parser = new Parser();
      parser.setLanguage(await Language.load(new URL(import.meta.resolve(languages[ext].wasm))));
      return parser;
    })());
  }
  return parsers.get(ext);
}

export const isMarkdown = (file) => /^\.(md|markdown)$/i.test(extname(file));
const isCode = (file) => Object.hasOwn(languages, extname(file));
export const supports = (file) => isCode(file) || isMarkdown(file);

async function withTree(file, text, use) {
  const ext = extname(file);
  if (!isCode(file)) return [];
  const { extract, repair } = languages[ext];
  const parser = await parserFor(ext);
  let tree = parser.parse(text);
  try {
    if (repair && tree.rootNode.hasError) {
      const again = parser.parse(repair(text));
      const better = !again.rootNode.hasError;
      (better ? tree : again).delete();
      if (better) tree = again;
    }
    return use(tree.rootNode, extract);
  } finally {
    tree.delete();
  }
}

export const symbolsOf = async (file, text) => (isMarkdown(file) ? markdown(text)
  : withTree(file, text, (root, extract) => extract(root).map((s) => ({ ...s, signature: oneLine(s.signature) }))));
export const tokensOf = (file, text) => withTree(file, text, (root) => highlight(root, text.split('\n')));
