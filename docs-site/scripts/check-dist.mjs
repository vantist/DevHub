#!/usr/bin/env node
// 檢查建置好的文件站：站內連結與錨點都存在，且四個語系的頁面一致。
// 用法：node scripts/check-dist.mjs [建置輸出目錄]（預設 ../public/docs；站外根目錄的頁面如 /changelog/ 只在 ../public 存在時檢查）。
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dist = resolve(process.argv[2] ?? join(here, '..', '..', 'public', 'docs'));
const siteRoot = dirname(dist); // public/：首頁站在這裡（/changelog/、/agents/、/icon.svg）
const BASE = '/docs/';
const LOCALES = ['', 'en/', 'ja/', 'ko/'];
const errors = [];

const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
if (!existsSync(dist)) { console.error(`✗ 找不到建置輸出：${dist}`); process.exit(1); }
const files = walk(dist);
const pages = files.filter((f) => f.endsWith('.html') && !f.startsWith(join(dist, 'pagefind') + sep));
const rel = (f) => f.slice(dist.length + 1).split(sep).join('/'); // Windows 的反斜線統一成 /

// 四語系頁數一致：以繁中（根）的頁面清單為準
const pageSet = (loc) => new Set(pages.map(rel).filter((p) => p !== '404.html')
  .filter((p) => (loc ? p.startsWith(loc) : !/^(en|ja|ko)\//.test(p))).map((p) => (loc ? p.slice(loc.length) : p)));
const base = pageSet('');
for (const loc of LOCALES.slice(1)) {
  const s = pageSet(loc);
  for (const p of base) if (!s.has(p)) errors.push(`${loc}${p} 缺少（繁中有）`);
  for (const p of s) if (!base.has(p)) errors.push(`${loc}${p} 多出（繁中沒有）`);
}

const idCache = new Map();
const idsOf = (file) => {
  if (!idCache.has(file)) idCache.set(file, new Set([...readFileSync(file, 'utf8').matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])));
  return idCache.get(file);
};
/** URL 路徑 → 檔案（目錄補 index.html）；站外根目錄的路徑對照 ../public。 */
const fileFor = (path) => {
  const inDocs = path.startsWith(BASE);
  const root = inDocs ? dist : siteRoot;
  const sub = inDocs ? path.slice(BASE.length) : path.slice(1);
  const f = join(root, decodeURI(sub));
  if (/\.[a-z0-9]+$/i.test(sub)) return existsSync(f) ? f : null;
  const idx = join(f, 'index.html');
  return existsSync(idx) ? idx : null;
};

const repoRoot = dirname(siteRoot);
const EDIT = 'https://github.com/vantist/DevHub/edit/main/';
for (const page of pages) {
  const html = readFileSync(page, 'utf8');
  // 「編輯此頁」連結要指到 repo 內真的存在的 docs/ 來源檔（editLink.baseUrl 設錯時會變成 404）
  for (const m of html.matchAll(/href="(https:\/\/github\.com\/vantist\/DevHub\/edit\/[^"]+)"/g)) {
    const u = m[1];
    if (!u.startsWith(`${EDIT}docs/`)) errors.push(`${rel(page)}：編輯連結不在 docs/ 底下 ${u}`);
    else if (existsSync(join(repoRoot, 'docs')) && !existsSync(join(repoRoot, decodeURI(u.slice(EDIT.length))))) errors.push(`${rel(page)}：編輯連結的來源檔不存在 ${u}`);
  }
  const here = `/${rel(page).replace(/index\.html$/, '')}`.replace(/^\//, BASE);
  for (const m of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
    let href = m[1].replace(/&amp;/g, '&');
    if (/^(https?:|mailto:|tel:|data:|javascript:)/.test(href)) continue;
    const [path, frag] = href.split('#');
    const target = path ? path : here;
    if (!target.startsWith('/')) { errors.push(`${rel(page)}：相對連結 ${href}`); continue; }
    // 首頁站的頁面只在整站建置（build:site 之後）時才存在
    if (!target.startsWith(BASE) && !existsSync(join(siteRoot, 'index.html'))) continue;
    const f = fileFor(target);
    if (!f) { errors.push(`${rel(page)}：連結目標不存在 ${href}`); continue; }
    if (frag && f.endsWith('.html') && !idsOf(f).has(decodeURI(frag))) errors.push(`${rel(page)}：錨點不存在 ${href}`);
  }
}

if (errors.length) { console.error(errors.map((e) => `✗ ${e}`).join('\n')); process.exit(1); }
console.log(`✓ 文件站檢查通過：${pages.length} 頁，四語系一致`);
