// 내 컴퓨터의 서버에 묻는다. 웹에서는 source-web.js가 이 자리를 대신한다
export const live = true; // 저장소가 계속 바뀐다
export const ready = true;

export async function get(path, query = {}) {
  const res = await fetch(`${path}?${new URLSearchParams(query)}`);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error);
  return body;
}
