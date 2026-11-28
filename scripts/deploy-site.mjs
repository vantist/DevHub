#!/usr/bin/env node
// 把 site/ 以 Workers 靜態資產（Worker 名稱 devhub，無 main 腳本）發佈到 devhub.vantist.dev。
// 自架 GitLab 無法使用 Cloudflare 的 Git 連動，因此用 wrangler 直接上傳；需先 `npx wrangler login`。
// wrangler 設定產生在暫存目錄、assets 只指向展開後的 site，不在 repo 內留下設定檔，避免整個 repo 被當資產。
// 用法：npm run deploy:site [-- --dry-run]（dry-run 只檢查並列出將上傳的檔案，不上傳）
import { cpSync, writeFileSync, mkdtempSync, readdirSync, readFileSync, lstatSync, rmSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dryRun = process.argv.includes('--dry-run');
const tmp = mkdtempSync(join(tmpdir(), 'devhub-site-'));
const out = join(tmp, 'site');
const fail = (msg) => { console.error(`✗ ${msg}`); rmSync(tmp, { recursive: true, force: true }); process.exit(1); };

// site/ui 是指向 ../ui 的 symlink，-L 展開成實體檔案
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

if (dryRun) {
  console.log(files.map((f) => '  ' + relative(out, f)).sort().join('\n'));
} else {
  // 純靜態 Worker：無 main；自訂網域 DNS 由 wrangler 在同帳號 zone 自動建立，workers.dev 關閉
  const config = {
    name: 'devhub', compatibility_date: '2026-11-01', workers_dev: false, preview_urls: false,
    routes: [{ pattern: 'devhub.vantist.dev', custom_domain: true }],
    assets: { directory: './site' },
  };
  writeFileSync(join(tmp, 'wrangler.jsonc'), JSON.stringify(config, null, 2));
  const r = spawnSync('npx', ['wrangler@4', 'deploy', '--config', join(tmp, 'wrangler.jsonc')], { stdio: 'inherit', cwd: tmp });
  rmSync(tmp, { recursive: true, force: true });
  process.exit(r.status ?? 1);
}
rmSync(tmp, { recursive: true, force: true });
