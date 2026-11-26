// 文件連結檢查：README、docs/*.md、skills、commands 與 site 的相對連結、錨點必須存在；README 與 docs/README.md 的導覽表一致。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rel = (p) => path.relative(ROOT, p);
const BLOB = 'https://github.com/vantist/DevHub/blob/main/';

const walk = (dir, ext) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(path.join(dir, e.name), ext) : e.name.endsWith(ext) ? [path.join(dir, e.name)] : []);

const MD_FILES = [
  path.join(ROOT, 'README.md'),
  ...walk(path.join(ROOT, 'docs'), '.md'),
  ...walk(path.join(ROOT, 'skills'), '.md'),
  ...walk(path.join(ROOT, 'commands'), '.md'),
];

const stripCode = (s) => s.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '');

/** GitLab 風格標題錨點：小寫、去掉標點、空白轉 -，重複標題加 -1、-2。 */
function anchors(md) {
  const seen = new Map(), out = new Set();
  for (const m of stripCode(md).matchAll(/^#{1,6}\s+(.+?)\s*#*$/gm)) {
    const text = m[1].replace(/`/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
    const base = text.toLowerCase().replace(/[^\p{L}\p{N}\p{M}_\s-]/gu, '').trim().replace(/\s/g, '-');
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.add(n ? `${base}-${n}` : base);
  }
  return out;
}

const cache = new Map();
const anchorsOf = (file) => {
  if (!cache.has(file)) {
    const s = fs.readFileSync(file, 'utf8');
    cache.set(file, file.endsWith('.html') ? new Set([...s.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])) : anchors(s));
  }
  return cache.get(file);
};

/** 檢查單一連結（相對於 fromFile），回傳錯誤字串或 null。 */
function check(fromFile, href) {
  if (/^(mailto:|tel:|javascript:)/.test(href)) return null;
  if (/^https?:\/\//.test(href)) {
    if (!href.startsWith(BLOB)) return null;
    href = path.join(ROOT, decodeURI(href.slice(BLOB.length)));
    fromFile = null;
  }
  const [target, frag] = (fromFile ? href : href.replace(ROOT + path.sep, '')).split('#');
  const file = fromFile ? (target ? path.resolve(path.dirname(fromFile), decodeURI(target)) : fromFile) : path.join(ROOT, target);
  if (!fs.existsSync(file)) return `檔案不存在：${href}`;
  if (frag && /\.(md|html)$/.test(file) && !anchorsOf(file).has(decodeURI(frag))) return `錨點不存在：${href}`;
  return null;
}

test('README、docs、skills、commands 的相對連結與錨點都存在', () => {
  const errors = [];
  for (const f of MD_FILES) {
    const text = stripCode(fs.readFileSync(f, 'utf8')).replace(/`[^`\n]*`/g, '');
    for (const m of text.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
      const e = check(f, m[1]);
      if (e) errors.push(`${rel(f)}：${e}`);
    }
  }
  assert.deepEqual(errors, []);
});

test('site/index.html 的連結與錨點都存在', () => {
  const f = path.join(ROOT, 'site/index.html');
  const html = fs.readFileSync(f, 'utf8');
  const errors = [];
  for (const m of html.matchAll(/\shref="([^"]+)"/g)) {
    const e = check(f, m[1]);
    if (e) errors.push(e);
  }
  assert.deepEqual(errors, []);
});

test('每份 docs 頁面開頭是「回 README｜文件導覽」', () => {
  for (const f of walk(path.join(ROOT, 'docs'), '.md')) {
    const first = fs.readFileSync(f, 'utf8').split('\n')[0];
    const want = path.basename(f) === 'README.md' ? '[← 回 README](../README.md)' : '[← 回 README](../README.md)｜[文件導覽](README.md)';
    assert.equal(first, want, rel(f));
  }
});

test('README 導覽表與 docs/README.md 一致，且涵蓋全部 docs 頁面', () => {
  const rows = (file, prefix) => [...fs.readFileSync(file, 'utf8').matchAll(/^\| \[([^\]]+)\]\(([^)]+)\) \| (.+) \|$/gm)]
    .map((m) => [m[2].slice(prefix.length), m[1], m[3]].join('｜'));
  const top = rows(path.join(ROOT, 'README.md'), 'docs/');
  const idx = rows(path.join(ROOT, 'docs/README.md'), '');
  assert.deepEqual(top, idx);
  const listed = new Set(top.map((r) => r.split('｜')[0]));
  const pages = fs.readdirSync(path.join(ROOT, 'docs')).filter((n) => n.endsWith('.md') && n !== 'README.md');
  assert.deepEqual([...listed].sort(), pages.sort());
});
