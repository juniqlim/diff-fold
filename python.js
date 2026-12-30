import { field, lines, members, parts } from './syntax.js';

const kinds = { function_definition: 'fn', class_definition: 'class' };

export function python(root) {
  const list = [];
  // inside면 함수 안이다. 거기서는 여러 줄짜리만 나눈다
  const walk = (parent, path, inside) => {
    for (const [first, node] of members(parent, ['comment'])) {
      const code = node.type === 'decorated_definition' ? field(node, 'definition') : node;
      const kind = kinds[code.type];
      if (inside && lines(node) === 1) continue;
      const row = { start: first.startPosition.row, end: node.endPosition.row };
      if (!kind) {
        const set = node.type === 'expression_statement' && node.namedChildren[0]?.type === 'assignment' ? node.namedChildren[0] : null;
        if (set && !path) list.push({ group: '', name: field(set, 'left').text, kind: 'const', ...row, ...parts(node, null) });
        else walk(node, path, inside); // if나 try 안에도 함수가 있을 수 있다
        continue;
      }
      const name = field(code, 'name').text;
      const body = field(code, 'body');
      const isTest = !path && (kind === 'fn' ? /^test_/ : /^Test|Tests?$/).test(name);
      const group = path || (isTest ? 'tests' : '');
      const at = [group, name].filter(Boolean).join('::');
      const symbol = { group: kind === 'class' ? at : group, name, kind, ...row, ...parts(node, body) };
      const index = list.push(symbol);
      walk(body, at, kind === 'fn');
      if (kind === 'fn' && !isTest && list.length > index) symbol.group = at; // 안쪽 함수가 있으면 한 묶음으로 보인다
    }
  };
  walk(root, '', false);
  return list.some((s) => s.kind !== 'const') ? list : [];
}
