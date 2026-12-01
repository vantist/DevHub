#!/usr/bin/env node
// 把 site/ 展開成可發佈的靜態目錄並檢查（GitHub Pages workflow 與本機預覽共用）：建置時把 src/ui/tokens.css 複製成 ui/tokens.css，
// 再確認沒有 symlink、不該發佈的檔案與敏感資訊，且四個語系頁面都在。
// 用法：npm run build:site [-- <輸出目錄>]（預設 public/，已列在 .gitignore）；輸出目錄會先被清空。
import { cpSync, readdirSync, readFileSync, lstatSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSION_PLACEHOLDER, LANGS, renderChangelogPage, renderAgentsPage, loadPrRefs } from './sitegen.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(process.argv[2] ?? join(root, 'public'));
const fail = (msg) => { console.error(`✗ ${msg}`); process.exit(1); };
if (out === root || out === join(root, 'site') || !relative(root, out) || relative(root, out).startsWith('..')) fail(`輸出目錄必須是 repo 內的子目錄（且不是 site/）：${out}`);

rmSync(out, { recursive: true, force: true });
cpSync(join(root, 'site'), out, { recursive: true });
// 介紹站與管理介面共用的設計 tokens：只複製 src/ui/tokens.css（管理介面的 index.html、前端模組、語系檔、圖示不發佈）
mkdirSync(join(out, 'ui'), { recursive: true });
cpSync(join(root, 'src', 'ui', 'tokens.css'), join(out, 'ui', 'tokens.css'));

// 版本號取自 package.json、更新紀錄頁取自 CHANGELOG*.md：發版時跟著更新，不必手改 site/
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
if (!/^\d+\.\d+\.\d+/.test(version)) fail(`package.json 的 version 格式不正確：${version}`);
// 條目裡的 (#PR編號) 以 git log 對照成 commit hash 連結（CI 要完整歷史，沒有時退回連到 PR 頁）
const refs = loadPrRefs(root);
// 四個語系（zh、en、ja、ko）各有首頁、更新紀錄頁與入門指南頁
for (const [lang, L] of Object.entries(LANGS)) {
  const dir = L.dir.replace(/^\//, ''); // '' | 'en/' | 'ja/' | 'ko/'
  const homeFile = join(dir, 'index.html');
  const raw = readFileSync(join(out, homeFile), 'utf8');
  // 首頁範本必須有版本佔位（否則版本標籤沒了卻沒人發現）；更新紀錄內容可以合法寫到字面的 __VERSION__，所以不掃全站
  if (!raw.includes(VERSION_PLACEHOLDER)) fail(`${homeFile} 缺少版本佔位 ${VERSION_PLACEHOLDER}`);
  const home = raw.replaceAll(VERSION_PLACEHOLDER, version);
  writeFileSync(join(out, homeFile), home);
  mkdirSync(join(out, dir, 'changelog'), { recursive: true });
  writeFileSync(join(out, dir, 'changelog', 'index.html'), renderChangelogPage({ home, lang, markdown: readFileSync(join(root, L.changelogMd), 'utf8'), version, refs }));
  // 入門指南頁的內容在 scripts/pages/（不隨 site/ 發佈），這裡套上首頁的頁首與頁尾
  mkdirSync(join(out, dir, 'agents'), { recursive: true });
  writeFileSync(join(out, dir, 'agents', 'index.html'), renderAgentsPage({ home, lang, main: readFileSync(join(root, 'scripts', 'pages', `agents.${lang}.html`), 'utf8').trim() }));
}

// 敏感資訊樣式：家目錄路徑、常見 token 格式、私鑰
const home = homedir();
const secretPatterns = [
  [home, '家目錄路徑'], [/\/Users\/[^/\s"']+/, 'macOS 使用者路徑'], [/\/home\/[^/\s"']+/, '/home/ 路徑'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, '私鑰'], [/\b(glpat|ghp|gho|xox[bap])-?[A-Za-z0-9_-]{16,}/, 'token'],
  [/\bsk-[A-Za-z0-9]{20,}/, 'API key'], [/\b(token|secret|password|api[_-]?key)\s*[:=]\s*["'][^"']{12,}["']/i, '疑似憑證'],
];
const banned = /(^|\/)(preview|node_modules|\.git|design-system|test|testdata|package(-lock)?\.json|\.env[^/]*)(\/|$)|\.(mjs|map|pem|key)$/;

const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = lstatSync(p);
    const rel = relative(out, p);
    if (st.isSymbolicLink()) fail(`展開後仍有 symlink：${rel}`);
    if (banned.test(rel)) fail(`不該發佈的檔案：${rel}`);
    if (st.isDirectory()) walk(p); else files.push(p);
  }
})(out);

for (const f of files) {
  if (!/\.(html|css|js|mjs|svg|json|txt|md|webmanifest)$/i.test(f)) continue;
  const text = readFileSync(f, 'utf8');
  for (const [pat, label] of secretPatterns) {
    if (typeof pat === 'string' ? text.includes(pat) : pat.test(text)) fail(`${relative(out, f)} 含${label}`);
  }
}
if (!files.some((f) => f.endsWith(join('ui', 'tokens.css')))) fail('缺少 ui/tokens.css');
// 四個語系的首頁、更新紀錄頁、入門指南頁與共用資源都要在
const need = ['site.css', 'site.js', ...Object.values(LANGS).flatMap((L) => ['', 'changelog/', 'agents/'].map((p) => join(L.dir.slice(1), p, 'index.html')))];
for (const n of need) {
  if (!files.some((f) => relative(out, f) === n)) fail(`缺少 ${n}`);
}
console.log(`✓ 檢查通過：${files.length} 個檔案（${out}）`);
