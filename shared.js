const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// 원격에서 받은 설명은 믿을 수 없으니 모양을 확인하고, 틀리면 null이다
export function readShared(value) {
  if (!isObject(value)) return null;
  const { id, at, summary, from, to, files } = value;
  const sha = /^[0-9a-f]{40,64}$/;
  const notes = isObject(files) && Object.values(files).every((f) => isObject(f)
    && Object.values(f).every((n) => isObject(n) && typeof n.text === 'string' && typeof n.mark === 'string'));
  return notes && /^[0-9a-f]+$/.test(id) && typeof summary === 'string' && sha.test(from) && sha.test(to) && !Number.isNaN(Date.parse(at))
    ? { id, at, summary, from, to, files } : null;
}

export const newestFirst = (works) => works.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
