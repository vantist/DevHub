#!/usr/bin/env node
// 把 site/ 展開成可發佈的靜態目錄並檢查（GitHub Pages workflow 與本機預覽共用）：site/ui 是指向 ../ui 的 symlink，
// 展開成實體檔案後確認沒有 symlink、不該發佈的檔案與敏感資訊，且兩個語系頁面都在。
// 用法：npm run build:site [-- <輸出目錄>]（預設 public/，已列在 .gitignore）；輸出目錄會先被清空。
import { cpSync, readdirSync, readFileSync, lstatSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(process.argv[2] ?? join(root, 'public'));
const fail = (msg) => { console.error(`✗ ${msg}`); process.exit(1); };
if (out === root || out === join(root, 'site') || !relative(root, out) || relative(root, out).startsWith('..')) fail(`輸出目錄必須是 repo 內的子目錄（且不是 site/）：${out}`);

rmSync(out, { recursive: true, force: true });
cpSync(join(root, 'site'), out, { recursive: true, dereference: true });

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
// 兩個語系頁面與共用資源都要在：/（zh-TW）、/en/（英文）、site.css、site.js
for (const need of ['index.html', join('en', 'index.html'), 'site.css', 'site.js']) {
  if (!files.some((f) => relative(out, f) === need)) fail(`缺少 ${need}`);
}
console.log(`✓ 檢查通過：${files.length} 個檔案（${out}）`);
