import { openGithub } from './github.js';
import { routes } from './routes.js';

// 서버 없이 브라우저가 GitHub에서 직접 읽는다
export const live = false;
const name = new URLSearchParams(location.search).get('repo');
export const ready = Boolean(name);
let answers;

export async function get(path, query = {}) {
  answers ??= routes(openGithub(name));
  return answers[path](new URLSearchParams(query));
}
