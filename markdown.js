import MarkdownIt from 'markdown-it';
import { paint } from './view.js';

const md = new MarkdownIt(); // 문서에 든 HTML은 글자로만 보인다
const linesOf = (text) => text.replace(/\n$/, '').split('\n');

// 문서 맨 앞의 --- 사이에 적은 정보. 줄 번호가 밀리지 않게 빈 줄로 바꾸고 읽는다
function parse(text) {
  const front = /^---\n(.*?\n)?---(?=\n|$)/s.exec(text);
  const env = {};
  const tokens = md.parse(front ? front[0].replace(/[^\n]/g, '') + text.slice(front[0].length) : text, env);
  return { tokens, env, front: front && (front[1] ?? '') };
}

const isHeading = (token) => token.type === 'heading_open' && token.level === 0; // 인용이나 목록 안의 제목은 나누지 않는다

// 제목부터 다음 제목 앞까지를 하나로 나눈다
export function markdown(text) {
  const { tokens } = parse(text);
  const lines = linesOf(text);
  const heads = tokens.flatMap((token, i) => (isHeading(token)
    ? [{ level: Number(token.tag[1]), name: tokens[i + 1].content.replace(/\s+/g, ' ') || '(untitled)', start: token.map[0], next: token.map[1] }] : []));
  if (!heads.length) return [];
  const part = (rest, start, next, end) => ({ ...rest, start, end, at: { row: start, column: 0 }, body: lines.slice(next, end + 1).join('\n') });
  const list = [];
  if (lines.slice(0, heads[0].start).some((line) => line.trim())) {
    list.push(part({ group: '', name: 'Intro', kind: 'intro', signature: 'Intro' }, 0, 0, heads[0].start - 1));
  }
  const above = []; // 지금 제목을 담는 위 제목들
  heads.forEach(({ level, name, start, next }, i) => {
    while (above.length && above.at(-1).level >= level) above.pop();
    const path = above.map((h) => h.name);
    if (heads[i + 1]?.level > level) path.push(name); // 아래 제목이 있으면 한 묶음으로 보인다
    list.push(part({ group: path.join('::'), name, kind: 'section', signature: `${'#'.repeat(level)} ${name}` }, start, next, (heads[i + 1]?.start ?? lines.length) - 1));
    above.push({ level, name });
  });
  return list;
}

const extensions = {
  js: 'js', javascript: 'js', jsx: 'jsx', ts: 'ts', typescript: 'ts', tsx: 'tsx',
  java: 'java', kotlin: 'kt', kt: 'kt', python: 'py', py: 'py', rust: 'rs', rs: 'rs',
};
const escape = md.utils.escapeHtml;
const isWeb = (url) => /^https?:\/\//i.test(url);

md.renderer.rules.fence = (tokens, i) => `<pre><code>${tokens[i].meta?.html ?? escape(tokens[i].content)}</code></pre>\n`;
// 저장소 안의 파일로 가는 주소는 아직 열 수 없어 링크로 만들지 않는다
md.renderer.rules.link_open = (tokens, i) => {
  const url = tokens[i].attrGet('href');
  return isWeb(url) ? `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">` : '<a>';
};
md.renderer.rules.image = (tokens, i, options, env, self) => {
  const url = tokens[i].attrGet('src');
  const alt = escape(self.renderInlineAsText(tokens[i].children, options, env));
  return isWeb(url) ? `<img src="${escape(url)}" alt="${alt}" loading="lazy" referrerpolicy="no-referrer">` : `[${alt}]`;
};

// 제목마다 { 시작 줄: HTML }. 제목은 접힌 줄에 이미 보이므로 뺀다. tokensOf는 코드 블록을 칠할 때 쓴다
export async function render(text, tokensOf) {
  const { tokens, env, front } = parse(text);
  for (const token of tokens) {
    const language = token.type === 'fence' && token.info.trim().split(/\s+/)[0].toLowerCase();
    if (!language || !Object.hasOwn(extensions, language)) continue;
    const code = token.content.replace(/\n$/, '');
    const colors = await tokensOf(`code.${extensions[language]}`, code);
    const line = (parts) => parts.map((p) => (p.kind ? `<span class="${p.kind}">${escape(p.text)}</span>` : escape(p.text))).join('');
    token.meta = { html: code.split('\n').map((row, i) => line(paint(row, colors[i]))).join('\n') };
  }
  const html = {};
  let start = null; // 아직 제목이 없으면 null이다
  let from = 0;
  const cut = (to) => {
    const part = md.renderer.render(tokens.slice(from, to), md.options, env);
    if (start !== null || part) html[start ?? 0] = part;
  };
  tokens.forEach((token, i) => {
    if (!isHeading(token)) return;
    cut(i);
    start = token.map[0];
    from = i + 3; // 제목은 여는 것, 글, 닫는 것 셋이다
  });
  cut(tokens.length);
  if (front) html[0] = `<pre><code>${escape(front)}</code></pre>\n${html[0] ?? ''}`;
  return html;
}
