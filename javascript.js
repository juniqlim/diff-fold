import { field, lines, members, parts } from './syntax.js';

const functions = new Set(['function_declaration', 'generator_function_declaration', 'function_expression', 'generator_function', 'arrow_function', 'method_definition']);
const classes = new Set(['class_declaration', 'abstract_class_declaration', 'class']);
// 본문이 없거나 안을 나누지 않는 TypeScript의 선언
const declarations = {
  interface_declaration: 'interface', enum_declaration: 'enum', type_alias_declaration: 'type',
  function_signature: 'fn', method_signature: 'fn', abstract_method_signature: 'fn',
};

// 이름이 붙은 함수나 클래스면 { name, kind, code }. code는 본문을 가진 노드다
function named(node) {
  const as = (name, code) => {
    const kind = functions.has(code?.type) ? 'fn' : classes.has(code?.type) ? 'class' : null;
    return kind && name ? { name, kind, code } : null;
  };
  if (Object.hasOwn(declarations, node.type)) return { name: field(node, 'name').text, kind: declarations[node.type], code: node };
  switch (node.type) {
    case 'ambient_declaration':
      return node.namedChildren[0] ? named(node.namedChildren[0]) : null;
    case 'internal_module': case 'module':
      return { name: field(node, 'name').text, kind: 'namespace', code: node };
    case 'export_statement': {
      const inner = field(node, 'declaration');
      return inner ? named(inner) : as('default', field(node, 'value'));
    }
    case 'function_declaration': case 'generator_function_declaration': case 'class_declaration': case 'abstract_class_declaration': case 'method_definition':
      return as(field(node, 'name')?.text ?? 'default', node);
    case 'public_field_definition':
      return as(field(node, 'name')?.text, field(node, 'value'));
    case 'field_definition':
      return as(field(node, 'property')?.text, field(node, 'value'));
    case 'pair':
      return as(field(node, 'key')?.text, field(node, 'value'));
    case 'lexical_declaration': case 'variable_declaration': {
      const list = node.namedChildren.filter((c) => c.type === 'variable_declarator');
      return list.length === 1 ? as(field(list[0], 'name').text, field(list[0], 'value')) : null;
    }
    case 'expression_statement': {
      const inner = node.namedChildren[0];
      if (inner?.type === 'assignment_expression') return as(field(inner, 'left').text, field(inner, 'right'));
      if (inner?.type === 'internal_module') return named(inner);
      return inner?.type === 'call_expression' ? testCase(inner) : null;
    }
    default:
      return null;
  }
}

function testCase(call) {
  if (!/^(test|it|describe)(\.\w+)*$/.test(field(call, 'function').text)) return null;
  const [title, ...rest] = field(call, 'arguments').namedChildren;
  const code = rest.findLast((c) => functions.has(c.type));
  if (!code || !['string', 'template_string'].includes(title.type)) return null;
  return { name: title.text.slice(1, -1), kind: 'test', code };
}

function constant(node) {
  const inner = node.type === 'export_statement' ? field(node, 'declaration') : node;
  if (!['lexical_declaration', 'variable_declaration'].includes(inner?.type)) return null;
  const names = inner.namedChildren.filter((c) => c.type === 'variable_declarator').map((c) => field(c, 'name').text.replace(/\s+/g, ' '));
  return { name: names.join(', '), kind: 'const', code: null };
}

export function javascript(root) {
  if (/.{2000}/.test(root.text)) return []; // 압축된 파일은 나눠도 읽을 수 없다
  const list = [];
  // place는 지금 보는 곳이 파일의 맨 위(top), 클래스(class), 테스트 묶음(tests), 함수 안(inside) 중 어디인지다
  const walk = (parent, path, place) => {
    for (const [first, node] of members(parent, ['comment', 'decorator'])) {
      let found = named(node) ?? (place === 'top' ? constant(node) : null);
      if (found?.kind === 'test' && !['top', 'tests'].includes(place)) found = null;
      if (place === 'inside' && lines(node) === 1) continue; // 함수 안의 한 줄짜리는 나눌 만큼 크지 않다
      if (!found) {
        if (lines(node) > 1) walk(node, path, 'inside');
        continue;
      }
      const { name, kind, code } = found;
      const at = path ? `${path}::${name}` : name;
      const body = field(code, 'body');
      if (kind === 'namespace') {
        if (body) walk(body, at, 'top');
        continue;
      }
      const symbol = { group: path, name, kind, start: first.startPosition.row, end: node.endPosition.row, ...parts(node, body) };
      const index = list.push(symbol);
      if (kind === 'test') {
        symbol.group = path || 'tests';
        if (/^describe/.test(node.text)) walk(body, `${symbol.group}::${name}`, 'tests'); // 테스트 하나의 안쪽은 나누지 않는다
      } else if (kind === 'class') {
        symbol.group = at;
        walk(body, at, 'class');
      } else if (kind === 'interface' || kind === 'enum') {
        symbol.group = at;
      } else if (body || kind === 'const') {
        walk(body ?? node, at, 'inside');
        if (list.length > index && kind === 'fn') symbol.group = at; // 안쪽 함수가 있으면 한 묶음으로 보인다
      }
    }
  };
  walk(root, '', 'top');
  return list.some((s) => s.kind !== 'const') ? list : [];
}
