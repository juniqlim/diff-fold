// 언어마다 쓰는 구조 읽기 도구
export const field = (node, name) => node?.childForFieldName(name) ?? null;
export const lines = (node) => node.endPosition.row - node.startPosition.row + 1;

// 자식마다 [바로 위에 붙은 주석까지 넣은 첫 노드, 자식]을 준다. leads는 다음 것에 붙는 노드의 종류다
export function* members(parent, leads) {
  let lead = null;
  let last = null;
  for (const node of parent.namedChildren) {
    if (leads.includes(node.type)) {
      if (last?.endPosition.row !== node.startPosition.row) lead ??= node; // 앞줄 끝에 붙은 말은 뒤의 것이 아니다
      continue;
    }
    yield [lead ?? node, node];
    lead = null;
    last = node;
  }
}

// 접었을 때 보일 부분과 본문을 나눈다. at은 그 부분이 시작하는 위치다
export const parts = (node, body) => ({
  at: node.startPosition, signature: body ? node.text.slice(0, body.startIndex - node.startIndex) : node.text, body: body?.text ?? '',
});
