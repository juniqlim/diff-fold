import { field, members, parts } from './syntax.js';

const comments = ['line_comment', 'block_comment'];

// 타입 안에 메서드를 두는 언어의 구조를 뽑는다. 필드와 초기화 코드는 타입 선언에 남긴다.
// describe는 노드를 { name, kind, body }로 읽는다. 메서드가 body 바로 아래에 없으면 inner로 알려 준다. 나눌 것이 아니면 null이다
const extractor = (describe) => (root) => {
  const list = [];
  const walk = (parent, path) => {
    for (const [first, node] of members(parent, comments)) {
      const found = describe(node, path);
      if (!found) continue;
      const { name, kind, body, inner = body } = found;
      const isType = !['fn', 'const', 'type'].includes(kind);
      const test = isType && !path && /@\w*Test\b/.test(node.text) ? 'tests' : '';
      const at = [path || test, name].filter(Boolean).join('::');
      list.push({ group: isType ? at : path, name, kind, start: first.startPosition.row, end: node.endPosition.row, ...parts(node, body) });
      if (isType && inner) walk(inner, at);
    }
  };
  walk(root, '');
  return list;
};

const javaKinds = {
  class_declaration: 'class', record_declaration: 'class', enum_declaration: 'enum',
  interface_declaration: 'interface', annotation_type_declaration: 'interface',
  method_declaration: 'fn', constructor_declaration: 'fn', compact_constructor_declaration: 'fn',
};
export const java = extractor((node) => {
  const kind = javaKinds[node.type];
  if (!kind) return null;
  const body = field(node, 'body');
  // enum의 메서드는 상수 목록 뒤에 따로 모여 있다
  const inner = body?.type === 'enum_body' ? body.namedChildren.find((c) => c.type === 'enum_body_declarations') : body;
  return { name: field(node, 'name').text, kind, body, inner };
});

const kotlinKinds = {
  class_declaration: 'class', object_declaration: 'class', companion_object: 'class',
  function_declaration: 'fn', secondary_constructor: 'fn', property_declaration: 'const', type_alias: 'type',
};
const kotlinBodies = ['class_body', 'enum_class_body', 'function_body', 'block'];
const kotlinNames = { companion_object: 'Companion', secondary_constructor: 'constructor' };
export const kotlin = extractor((node, path) => {
  let kind = kotlinKinds[node.type];
  if (!kind || (kind === 'const' && path)) return null; // 타입 안의 속성은 타입 선언에 남긴다
  const body = node.namedChildren.find((c) => kotlinBodies.includes(c.type)) ?? null;
  if (node.type === 'class_declaration') {
    if (body?.type === 'enum_class_body') kind = 'enum';
    else if (node.children.some((c) => c.type === 'interface')) kind = 'interface';
  }
  const named = field(node, 'name') ?? field(node, 'type') ?? node.namedChildren.find((c) => c.type === 'variable_declaration')?.namedChildren[0];
  return { name: named?.text.replaceAll('`', '') ?? kotlinNames[node.type] ?? '?', kind, body };
});
