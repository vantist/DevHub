// 介紹首頁的建置期內容：把 CHANGELOG.md／CHANGELOG.en.md 轉成更新紀錄頁，並把版本號注入首頁。
// 版本與更新紀錄都來自 repo 內的檔案（package.json、CHANGELOG*.md），所以每次發版自動跟上，不必手改 site/。
import { posix } from 'node:path';
import { spawnSync } from 'node:child_process';

export const SITE_URL = 'https://devhub.vantist.dev';
export const REPO_URL = 'https://github.com/vantist/DevHub';
export const VERSION_PLACEHOLDER = '__VERSION__';

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// 站內相對連結（docs/…、README.en.md）一律指向 GitHub 上的檔案
const repoLink = (href) => (/^(https?:|#|mailto:)/.test(href) ? href : `${REPO_URL}/blob/main/${href}`);

/**
 * 對照表 PR 編號 → commit 短 hash：squash merge 的 commit 標題結尾是 `(#N)`，建置時用 git log 解析。
 * 沒有 git、淺層 clone 或 PR 尚未合併時查不到，`(#N)` 就退而連到 PR 頁。
 */
export function loadPrRefs(root) {
  const refs = new Map();
  const r = spawnSync('git', ['log', '--format=%H%x09%s'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) return refs;
  for (const line of r.stdout.split('\n')) {
    const m = /^([0-9a-f]{40})\t.*\(#(\d+)\)$/.exec(line);
    if (m && !refs.has(m[2])) refs.set(m[2], m[1].slice(0, 7));
  }
  return refs;
}

/** 條目裡的 `(#N)`：查得到 commit 就顯示短 hash 連結，否則連到 PR 頁。 */
const prRef = (n, refs) => (refs.has(n) ? `(<a href="${REPO_URL}/commit/${refs.get(n)}"><code>${refs.get(n)}</code></a>)` : `(<a href="${REPO_URL}/pull/${n}">#${n}</a>)`);

/** 行內語法：`code`、**粗體**、[文字](連結)、<自動連結>、`(#PR編號)`（見 loadPrRefs）。先跳脫 HTML，再套用語法，所以內容不會被當成標籤。 */
export function renderInline(text, refs = new Map()) {
  const codes = [];
  const masked = text.replace(/`([^`]*)`/g, (_, c) => `\u0000${codes.push(`<code>${esc(c)}</code>`) - 1}\u0000`);
  return esc(masked)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, h) => `<a href="${repoLink(h)}">${t}</a>`)
    .replace(/&lt;(https?:\/\/[^\s&]+)&gt;/g, '<a href="$1">$1</a>')
    .replace(/\(#(\d+)\)/g, (_, n) => prRef(n, refs))
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/\u0000(\d+)\u0000/g, (_, i) => codes[i]);
}

/**
 * 解析 CHANGELOG 格式：`## 版本` 為區段標題，其下是段落、`- ` 條列與 ``` 程式碼區塊；開頭 `# ` 標題與說明段落忽略。
 * 版本標題可帶發布日期：`## 0.14.0 — 2026-12-01`（日期可省略，也接受 `## [0.14.0] - 2026-12-01`）。
 * 回傳 [{version, date, html, items}]，`date` 沒寫為 null，`items` 是條列數量，供測試比對兩語系同步。
 */
export function parseChangelog(md, refs = new Map()) {
  const sections = [];
  let cur = null, list = null, fence = null;
  const closeList = () => { if (list) { cur.html.push('</ul>'); list = null; } };
  for (const line of md.split(/\r?\n/)) {
    if (fence) {
      if (line.startsWith('```')) { cur.html.push(`<div class="code"><pre><code>${esc(fence.join('\n'))}</code></pre></div>`); fence = null; } else fence.push(line);
      continue;
    }
    const h = /^## \[?([^\s\]]+)\]?(?:\s+[—–-]\s+(\d{4}-\d{2}-\d{2}))?\s*$/.exec(line);
    if (h) { closeList(); cur = { version: h[1], date: h[2] ?? null, html: [], items: 0 }; sections.push(cur); continue; }
    if (!cur) continue;
    if (line.startsWith('```')) { closeList(); fence = []; continue; }
    const li = /^- (.*)$/.exec(line);
    if (li) { if (!list) { cur.html.push('<ul>'); list = true; } cur.items++; cur.html.push(`<li>${renderInline(li[1], refs)}</li>`); continue; }
    if (!line.trim()) { closeList(); continue; }
    closeList();
    cur.html.push(`<p>${renderInline(line.trim(), refs)}</p>`);
  }
  closeList();
  return sections;
}

/** 四個語系：首頁所在目錄、`<html lang>`、頁面文字。每個頁面（首頁、更新紀錄、入門指南）都有這四個版本。 */
export const LANGS = {
  zh: {
    dir: '/', html: 'zh-Hant-TW', latest: '最新', changelogTitle: '更新紀錄', changelogMd: 'CHANGELOG.md',
    changelogHeadTitle: '更新紀錄 — devhub', changelogDesc: 'devhub 各版本的更新內容。',
    note: (v, md) => `<p class="note">目前版本 ${esc(v)}。各版本發佈檔在 <a href="${REPO_URL}/releases">GitHub Releases</a>；<a href="${REPO_URL}/blob/main/${md}">原始檔</a>。</p>`,
    agentsTitle: '跟 agent 怎麼說 — devhub', agentsDesc: '給 Claude Code、Codex、Antigravity 的範例句：用說的就能設定與操作 devhub。',
  },
  en: {
    dir: '/en/', html: 'en', latest: 'Latest', changelogTitle: 'Changelog', changelogMd: 'CHANGELOG.en.md',
    changelogHeadTitle: 'Changelog — devhub', changelogDesc: 'Release notes for every devhub version.',
    note: (v, md) => `<p class="note">Current version ${esc(v)}. Release builds are on <a href="${REPO_URL}/releases">GitHub Releases</a>; <a href="${REPO_URL}/blob/main/${md}">source file</a>.</p>`,
    agentsTitle: 'What to tell your agent — devhub', agentsDesc: 'Copy-ready prompts for Claude Code, Codex and Antigravity: set up and run devhub by just asking.',
  },
  ja: {
    dir: '/ja/', html: 'ja', latest: '最新', changelogTitle: '更新履歴', changelogMd: 'CHANGELOG.ja.md',
    changelogHeadTitle: '更新履歴 — devhub', changelogDesc: 'devhub の各バージョンの更新内容。',
    note: (v, md) => `<p class="note">現在のバージョンは ${esc(v)} です。各バージョンのリリースは <a href="${REPO_URL}/releases">GitHub Releases</a> にあります。<a href="${REPO_URL}/blob/main/${md}">元ファイル</a>。</p>`,
    agentsTitle: 'エージェントへの頼み方 — devhub', agentsDesc: 'Claude Code・Codex・Antigravity 向けのコピーして使える依頼文：頼むだけで devhub を設定・操作できます。',
  },
  ko: {
    dir: '/ko/', html: 'ko', latest: '최신', changelogTitle: '변경 기록', changelogMd: 'CHANGELOG.ko.md',
    changelogHeadTitle: '변경 기록 — devhub', changelogDesc: 'devhub 버전별 변경 내용.',
    note: (v, md) => `<p class="note">현재 버전은 ${esc(v)}입니다. 버전별 릴리스는 <a href="${REPO_URL}/releases">GitHub Releases</a>에 있습니다. <a href="${REPO_URL}/blob/main/${md}">원본 파일</a>.</p>`,
    agentsTitle: '에이전트에게 부탁하기 — devhub', agentsDesc: 'Claude Code, Codex, Antigravity용 복사해서 쓰는 요청 문장: 말로 부탁하는 것만으로 devhub를 설정하고 조작할 수 있습니다.',
  },
};

/**
 * 以首頁的 `<head>`、頁首與頁尾為底，產生子頁（更新紀錄、入門指南）：首頁在該語系的 `dir`，子頁在其下的 `slug/`。
 * 首頁裡的相對連結與錨點重新換算成從新頁面出發的路徑，三個語言切換各自改指向該語系的同名子頁，頁首對應的選單項目標示為目前頁。
 */
function subpage({ home, lang, slug, title, desc, main }) {
  const homeDir = LANGS[lang].dir;
  const pageDir = `${homeDir}${slug}/`;
  const rel = (to) => posix.relative(pageDir, to) || '.';
  const fix = (html) => html.replace(/\b(href|src)="([^"]*)"/g, (m, attr, url) => {
    if (/^(https?:|mailto:)/.test(url)) return m;
    const u = new URL(url, `https://x${homeDir}`);
    const r = posix.relative(pageDir, u.pathname);
    return `${attr}="${r ? r + (u.pathname.endsWith('/') ? '/' : '') : './'}${u.hash}"`;
  });
  const pick = (re, what) => { const m = re.exec(home); if (!m) throw new Error(`首頁缺少 ${what}`); return m[0]; };
  const alt = Object.entries(LANGS).map(([, L]) => `<link rel="alternate" hreflang="${L.html}" href="${SITE_URL}${L.dir}${slug}/">`);
  const head = fix(pick(/<head>[\s\S]*?<\/head>/, '<head>'))
    .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
    .replace(/(<meta name="description" content=")[^"]*"/, `$1${desc}"`)
    .replace(/<link rel="(?:canonical|alternate)"[^>]*>\n?/g, '')
    .replace('</head>', [`<link rel="canonical" href="${SITE_URL}${pageDir}">`, ...alt, `<link rel="alternate" hreflang="x-default" href="${SITE_URL}/${slug}/">`, '</head>'].join('\n'));
  const header = fix(pick(/<a class="skip"[\s\S]*?<\/header>/, '頁首').replace(`<a href="${slug}/">`, `<a href="${slug}/" aria-current="page">`))
    .replace(/(<a class="skip" href=")[^"]*"/, '$1#main"')
    .replace(/(<a class="lang" href=")[^"]*"( hreflang="([^"]+)")/g, (m, a, b, c) => {
      const L = Object.values(LANGS).find((x) => x.html === c);
      if (!L) throw new Error(`首頁的語言切換有未知語系 ${c}`);
      return `${a}${rel(`${L.dir}${slug}/`)}/"${b}`;
    });
  const footer = fix(pick(/<footer>[\s\S]*?<\/footer>\r?\n<script src="[^"]*"><\/script>/, '頁尾'));
  return `<!doctype html>\n<html lang="${LANGS[lang].html}">\n${head}\n<body>\n${header}\n\n${main}\n\n${footer}\n</body>\n</html>\n`;
}

/** 更新紀錄頁：內容取自 CHANGELOG*.md。 */
export function renderChangelogPage({ home, lang, markdown, version, refs }) {
  const L = LANGS[lang];
  const sections = parseChangelog(markdown, refs);
  const body = sections.map((s, i) => {
    const id = `v${s.version.replace(/\./g, '-')}`;
    const tag = i === 0 ? `<span class="tag-latest">${L.latest}</span>` : '';
    return `<section class="rel" id="${id}"><h2><a href="#${id}">${esc(s.version)}</a>${tag}${s.date ? `<time class="rel-date" datetime="${s.date}">${s.date}</time>` : ''}</h2>\n${s.html.join('\n')}\n</section>`;
  }).join('\n');
  return subpage({
    home, lang, slug: 'changelog', title: L.changelogHeadTitle, desc: L.changelogDesc,
    main: `<main id="main" class="wrap changelog">\n<h1>${L.changelogTitle}</h1>\n${L.note(version, L.changelogMd)}\n${body}\n</main>`,
  });
}

/** 入門指南頁「跟 agent 怎麼說」：內容是 scripts/pages/agents.<lang>.html 的 `<main>` 片段，套上首頁的頁首與頁尾。 */
export function renderAgentsPage({ home, lang, main }) {
  const L = LANGS[lang];
  return subpage({ home, lang, slug: 'agents', main, title: L.agentsTitle, desc: L.agentsDesc });
}
