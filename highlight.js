// 구문 트리에서 색칠할 글자를 찾는다. 언어마다 규칙을 두지 않고 노드 이름의 공통점을 쓴다
const named = [
  ['comment', /comment$|^(shebang|hash_bang_line)$/],
  ['string', /^(string|template_string|regex)$|(string|char|character)_literal$/],
  ['number', /^(number|integer|float)$|(integer|floating_point|float|number)_literal$/],
  ['type', /^(type_identifier|(predefined|primitive|boolean|integral|floating_point|void)_type)$/],
  ['keyword', /^(true|false|null|none|undefined|this|super|self|crate|mutable_specifier|null_literal|boolean_literal)$/],
];
const word = /^!?[a-z][a-z_-]*[@?!]?$/; // 키워드는 단어 자체가 노드 이름이다
const inserted = /^(interpolation|template_substitution)$/; // 문자열 안에 끼운 코드
const call = /^(call|call_expression|macro_invocation)$/;
const path = /^(member_expression|attribute|field_expression|scoped_identifier|navigation_expression)$/;

function kindOf(node, parent) {
  if (!node.isNamed) return word.test(node.type) ? 'keyword' : null;
  if (node.type === 'identifier') {
    if (/^(user_type|type)$/.test(parent?.type)) return 'type';
    return /^(true|false|null)$/.test(node.text) ? 'keyword' : null; // 코틀린은 이것도 이름으로 읽는다
  }
  return named.find(([, types]) => types.test(node.type))?.[0] ?? null;
}

// 함수와 타입의 이름은 노드만 봐서는 모르고, 어디에 쓰였는지로 안다
function nameIn(node) {
  if (call.test(node.type)) {
    let callee = node.firstChild;
    while (callee && path.test(callee.type)) callee = callee.lastChild;
    return /identifier$/.test(callee?.type) ? [callee.id, 'function'] : null;
  }
  const holds = node.type === 'variable_declarator' && /function/.test(node.childForFieldName('value')?.type);
  const kind = holds || /function|method/.test(node.type) ? 'function' : /^(class|interface|enum|object|record)_/.test(node.type) ? 'type' : null;
  const name = kind && node.childForFieldName('name');
  return name ? [name.id, kind] : null;
}

// 줄마다 [시작, 끝, 종류] 목록을 준다
export function highlight(root, lines) {
  const tokens = lines.map(() => []);
  const names = new Map();
  const add = (from, to, kind) => {
    if (!kind) return;
    for (let row = from.row; row <= to.row && row < lines.length; row++) {
      const start = row === from.row ? from.column : 0;
      const end = row === to.row ? to.column : lines[row].length;
      const last = tokens[row].at(-1);
      if (last?.[1] === start && last[2] === kind) last[1] = end;
      else if (end > start) tokens[row].push([start, end, kind]);
    }
  };
  const walk = (node, parent, outer) => {
    const name = node.isNamed && nameIn(node);
    if (name) names.set(...name);
    const kind = inserted.test(node.type) ? null : outer ?? names.get(node.id) ?? kindOf(node, parent);
    let at = node.startPosition;
    for (const child of node.children) {
      add(at, child.startPosition, kind);
      walk(child, node, kind);
      at = child.endPosition;
    }
    add(at, node.endPosition, kind);
  };
  walk(root, null, null);
  return tokens;
}
