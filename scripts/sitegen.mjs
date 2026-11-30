// 介紹首頁的建置期內容：把 CHANGELOG.md／CHANGELOG.en.md 轉成更新紀錄頁，並把版本號注入首頁。
// 版本與更新紀錄都來自 repo 內的檔案（package.json、CHANGELOG*.md），所以每次發版自動跟上，不必手改 site/。
import { posix } from 'node:path';

export const SITE_URL = 'https://devhub.vantist.dev';
export const REPO_URL = 'https://github.com/vantist/DevHub';
export const VERSION_PLACEHOLDER = '__VERSION__';

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// 站內相對連結（docs/…、README.en.md）一律指向 GitHub 上的檔案
const repoLink = (href) => (/^(https?:|#|mailto:)/.test(href) ? href : `${REPO_URL}/blob/main/${href}`);

/** 行內語法：`code`、**粗體**、[文字](連結)、<自動連結>。先跳脫 HTML，再套用語法，所以內容不會被當成標籤。 */
export function renderInline(text) {
  const codes = [];
  const masked = text.replace(/`([^`]*)`/g, (_, c) => `\u0000${codes.push(`<code>${esc(c)}</code>`) - 1}\u0000`);
  return esc(masked)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, h) => `<a href="${repoLink(h)}">${t}</a>`)
    .replace(/&lt;(https?:\/\/[^\s&]+)&gt;/g, '<a href="$1">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/\u0000(\d+)\u0000/g, (_, i) => codes[i]);
}

/**
 * 解析 CHANGELOG 格式：`## 版本` 為區段標題，其下是段落、`- ` 條列與 ``` 程式碼區塊；開頭 `# ` 標題與說明段落忽略。
 * 回傳 [{version, html, items}]，`items` 是條列數量，供測試比對兩語系同步。
 */
export function parseChangelog(md) {
  const sections = [];
  let cur = null, list = null, fence = null;
  const closeList = () => { if (list) { cur.html.push('</ul>'); list = null; } };
  for (const line of md.split(/\r?\n/)) {
    if (fence) {
      if (line.startsWith('```')) { cur.html.push(`<div class="code"><pre><code>${esc(fence.join('\n'))}</code></pre></div>`); fence = null; } else fence.push(line);
      continue;
    }
    const h = /^## (\S+)\s*$/.exec(line);
    if (h) { closeList(); cur = { version: h[1], html: [], items: 0 }; sections.push(cur); continue; }
    if (!cur) continue;
    if (line.startsWith('```')) { closeList(); fence = []; continue; }
    const li = /^- (.*)$/.exec(line);
    if (li) { if (!list) { cur.html.push('<ul>'); list = true; } cur.items++; cur.html.push(`<li>${renderInline(li[1])}</li>`); continue; }
    if (!line.trim()) { closeList(); continue; }
    closeList();
    cur.html.push(`<p>${renderInline(line.trim())}</p>`);
  }
  closeList();
  return sections;
}

/**
 * 以首頁的 `<head>`、頁首與頁尾為底，產生子頁（更新紀錄、入門指南）：首頁在 `homeDir`（`/` 或 `/en/`），子頁在其下的 `slug/`。
 * 首頁裡的相對連結與錨點重新換算成從新頁面出發的路徑，語言切換改指向另一語系的同名子頁，頁首對應的選單項目標示為目前頁。
 */
function subpage({ home, lang, slug, title, desc, main }) {
  const en = lang === 'en';
  const homeDir = en ? '/en/' : '/';
  const pageDir = `${homeDir}${slug}/`;
  const other = en ? `/${slug}/` : `/en/${slug}/`;
  const rel = (to) => posix.relative(pageDir, to) || '.';
  const fix = (html) => html.replace(/\b(href|src)="([^"]*)"/g, (m, attr, url) => {
    if (/^(https?:|mailto:)/.test(url)) return m;
    const u = new URL(url, `https://x${homeDir}`);
    const r = posix.relative(pageDir, u.pathname);
    return `${attr}="${r ? r + (u.pathname.endsWith('/') ? '/' : '') : './'}${u.hash}"`;
  });
  const pick = (re, what) => { const m = re.exec(home); if (!m) throw new Error(`首頁缺少 ${what}`); return m[0]; };
  const head = fix(pick(/<head>[\s\S]*?<\/head>/, '<head>'))
    .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
    .replace(/(<meta name="description" content=")[^"]*"/, `$1${desc}"`)
    .replace(/<link rel="(?:canonical|alternate)"[^>]*>\n?/g, '')
    .replace('</head>', [
      `<link rel="canonical" href="${SITE_URL}${pageDir}">`,
      `<link rel="alternate" hreflang="zh-Hant-TW" href="${SITE_URL}/${slug}/">`,
      `<link rel="alternate" hreflang="en" href="${SITE_URL}/en/${slug}/">`,
      `<link rel="alternate" hreflang="x-default" href="${SITE_URL}/${slug}/">`,
      '</head>'].join('\n'));
  const header = fix(pick(/<a class="skip"[\s\S]*?<\/header>/, '頁首').replace(`<a href="${slug}/">`, `<a href="${slug}/" aria-current="page">`))
    .replace(/(<a class="skip" href=")[^"]*"/, '$1#main"')
    .replace(/(<a class="lang" href=")[^"]*"/, `$1${rel(other)}/"`);
  const footer = fix(pick(/<footer>[\s\S]*?<\/footer>\r?\n<script src="[^"]*"><\/script>/, '頁尾'));
  return `<!doctype html>\n<html lang="${en ? 'en' : 'zh-Hant-TW'}">\n${head}\n<body>\n${header}\n\n${main}\n\n${footer}\n</body>\n</html>\n`;
}

/** 更新紀錄頁：內容取自 CHANGELOG*.md。 */
export function renderChangelogPage({ home, lang, markdown, version }) {
  const en = lang === 'en';
  const sections = parseChangelog(markdown);
  const body = sections.map((s, i) => {
    const id = `v${s.version.replace(/\./g, '-')}`;
    const tag = i === 0 ? `<span class="tag-latest">${en ? 'Latest' : '最新'}</span>` : '';
    return `<section class="rel" id="${id}"><h2><a href="#${id}">${esc(s.version)}</a>${tag}</h2>\n${s.html.join('\n')}\n</section>`;
  }).join('\n');
  const lead = en
    ? `<p class="note">Current version ${esc(version)}. Release builds are on <a href="${REPO_URL}/releases">GitHub Releases</a>; <a href="${REPO_URL}/blob/main/CHANGELOG.en.md">source file</a>.</p>`
    : `<p class="note">目前版本 ${esc(version)}。各版本發佈檔在 <a href="${REPO_URL}/releases">GitHub Releases</a>；<a href="${REPO_URL}/blob/main/CHANGELOG.md">原始檔</a>。</p>`;
  return subpage({
    home, lang, slug: 'changelog',
    title: en ? 'Changelog — devhub' : '更新紀錄 — devhub',
    desc: en ? 'Release notes for every devhub version.' : 'devhub 各版本的更新內容。',
    main: `<main id="main" class="wrap changelog">\n<h1>${en ? 'Changelog' : '更新紀錄'}</h1>\n${lead}\n${body}\n</main>`,
  });
}

/** 入門指南頁「跟 agent 怎麼說」：內容是 scripts/pages/agents.<lang>.html 的 `<main>` 片段，套上首頁的頁首與頁尾。 */
export function renderAgentsPage({ home, lang, main }) {
  const en = lang === 'en';
  return subpage({
    home, lang, slug: 'agents', main,
    title: en ? 'What to tell your agent — devhub' : '跟 agent 怎麼說 — devhub',
    desc: en ? 'Copy-ready prompts for Claude Code, Codex and Antigravity: set up and run devhub by just asking.' : '給 Claude Code、Codex、Antigravity 的範例句：用說的就能設定與操作 devhub。',
  });
}
