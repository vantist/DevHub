#!/usr/bin/env node
// 把 site/ 展開成可發佈的靜態目錄並檢查（GitHub Pages workflow 與本機預覽共用）：site/ui 是指向 ../ui 的 symlink，
// 展開成實體檔案後確認沒有 symlink、不該發佈的檔案與敏感資訊，且兩個語系頁面都在。
// 用法：npm run build:site [-- <輸出目錄>]（預設 public/，已列在 .gitignore）；輸出目錄會先被清空。
import { cpSync, readdirSync, readFileSync, lstatSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSION_PLACEHOLDER, renderChangelogPage, renderAgentsPage } from './sitegen.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(process.argv[2] ?? join(root, 'public'));
const fail = (msg) => { console.error(`✗ ${msg}`); process.exit(1); };
if (out === root || out === join(root, 'site') || !relative(root, out) || relative(root, out).startsWith('..')) fail(`輸出目錄必須是 repo 內的子目錄（且不是 site/）：${out}`);

rmSync(out, { recursive: true, force: true });
// ui/i18n*（管理介面的語系檔與模組）只給管理介面用，介紹站不需要，不發佈
cpSync(join(root, 'site'), out, { recursive: true, dereference: true, filter: (src) => !/[\\/]ui[\\/]i18n/.test(src) });

// 日文、韓文首頁沒有自己的更新紀錄頁與入門指南頁（導向英文頁）；這裡只注入版本號
for (const f of [join('ja', 'index.html'), join('ko', 'index.html')]) {
  const raw = readFileSync(join(out, f), 'utf8');
  if (!raw.includes(VERSION_PLACEHOLDER)) fail(`${f} 缺少版本佔位 ${VERSION_PLACEHOLDER}`);
  writeFileSync(join(out, f), raw.replaceAll(VERSION_PLACEHOLDER, JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version));
}
// 版本號取自 package.json、更新紀錄頁取自 CHANGELOG*.md：發版時跟著更新，不必手改 site/
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
if (!/^\d+\.\d+\.\d+/.test(version)) fail(`package.json 的 version 格式不正確：${version}`);
const homes = { zh: ['index.html', 'CHANGELOG.md', 'changelog', 'agents'], en: [join('en', 'index.html'), 'CHANGELOG.en.md', join('en', 'changelog'), join('en', 'agents')] };
for (const [lang, [homeFile, mdFile, dir, agentsDir]] of Object.entries(homes)) {
  const raw = readFileSync(join(out, homeFile), 'utf8');
  // 首頁範本必須有版本佔位（否則版本標籤沒了卻沒人發現）；更新紀錄內容可以合法寫到字面的 __VERSION__，所以不掃全站
  if (!raw.includes(VERSION_PLACEHOLDER)) fail(`${homeFile} 缺少版本佔位 ${VERSION_PLACEHOLDER}`);
  const home = raw.replaceAll(VERSION_PLACEHOLDER, version);
  writeFileSync(join(out, homeFile), home);
  mkdirSync(join(out, dir), { recursive: true });
  writeFileSync(join(out, dir, 'index.html'), renderChangelogPage({ home, lang, markdown: readFileSync(join(root, mdFile), 'utf8'), version }));
  // 入門指南頁的內容在 scripts/pages/（不隨 site/ 發佈），這裡套上首頁的頁首與頁尾
  mkdirSync(join(out, agentsDir), { recursive: true });
  writeFileSync(join(out, agentsDir, 'index.html'), renderAgentsPage({ home, lang, main: readFileSync(join(root, 'scripts', 'pages', `agents.${lang}.html`), 'utf8').trim() }));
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
// 兩個語系的首頁、更新紀錄頁與共用資源都要在：/（zh-TW）、/en/（英文）、/changelog/、/en/changelog/、/agents/、/en/agents/、site.css、site.js
for (const need of ['index.html', join('en', 'index.html'), join('ja', 'index.html'), join('ko', 'index.html'), join('changelog', 'index.html'), join('en', 'changelog', 'index.html'), join('agents', 'index.html'), join('en', 'agents', 'index.html'), 'site.css', 'site.js']) {
  if (!files.some((f) => relative(out, f) === need)) fail(`缺少 ${need}`);
}
console.log(`✓ 檢查通過：${files.length} 個檔案（${out}）`);
