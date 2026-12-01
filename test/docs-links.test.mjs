// 文件連結檢查：README、docs/*.md、skills、commands 與 site 的相對連結、錨點必須存在；README 與 docs/README.md 的導覽表一致。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rel = (p) => path.relative(ROOT, p);
const BLOB = 'https://github.com/vantist/DevHub/blob/main/';
const SITE_DOCS = /^(?:https:\/\/devhub\.vantist\.dev)?\/docs\/(?:(en|ja|ko)\/)?([a-z-]*)\/?(#.*)?$/;

/** 文件站網址（https://devhub.vantist.dev/docs/…、/docs/…）→ 對應的來源檔 docs/[語系/]頁面.md 與錨點；不是文件站網址回傳 null。 */
export function docsSiteTarget(href) {
  const m = SITE_DOCS.exec(href);
  if (!m) return null;
  const at = (loc) => path.join(ROOT, 'docs', loc ?? '', `${m[2] || 'README'}.md`);
  // 日、韓文件尚未翻譯的頁面，文件站退回顯示英文版（Starlight 預設行為），錨點也以英文版為準
  const file = fs.existsSync(at(m[1])) ? at(m[1]) : at('en');
  return { file, frag: m[3]?.slice(1) };
}

const walk = (dir, ext) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(path.join(dir, e.name), ext) : e.name.endsWith(ext) ? [path.join(dir, e.name)] : []);

const MD_FILES = [
  path.join(ROOT, 'README.md'),
  path.join(ROOT, 'README.en.md'),
  path.join(ROOT, 'README.ja.md'),
  path.join(ROOT, 'README.ko.md'),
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
  const site = docsSiteTarget(href);
  if (site) {
    if (!fs.existsSync(site.file)) return `文件站頁面不存在：${href}`;
    return site.frag && !anchorsOf(site.file).has(decodeURI(site.frag)) ? `錨點不存在：${href}` : null;
  }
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

for (const page of ['site/index.html', 'site/en/index.html', 'site/ja/index.html', 'site/ko/index.html']) {
  test(`${page} 的連結與錨點都存在`, () => {
    const f = path.join(ROOT, page);
    const html = fs.readFileSync(f, 'utf8');
    const errors = [];
    for (const m of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
      // 更新紀錄與入門指南頁由 build:site 產生（test/changelog.test.mjs 檢查建置結果的連結），原始碼裡沒有對應檔案
      if (['changelog/', 'agents/'].includes(m[1])) continue;
      // ui/tokens.css 是 build:site 從 src/ui/tokens.css 複製出來的，site/ 底下沒有副本
      if (/(^|\/)ui\/tokens\.css$/.test(m[1])) { if (!fs.existsSync(path.join(ROOT, 'src/ui/tokens.css'))) errors.push('src/ui/tokens.css 不存在'); continue; }
      const e = check(f, m[1]);
      if (e) errors.push(e);
    }
    assert.deepEqual(errors, []);
  });
}

/** 各語系的文件頁首與導覽表規格：zh 在 docs/，en 在 docs/en/。 */
const LANGS = {
  zh: {
    dir: path.join(ROOT, 'docs'), readme: path.join(ROOT, 'README.md'), upPrefix: 'docs/',
    head: (n) => (n === 'README.md' ? '[← 回 README](../README.md)｜[English](en/README.md)' : `[← 回 README](../README.md)｜[文件導覽](README.md)｜[English](en/${n})`),
  },
  en: {
    dir: path.join(ROOT, 'docs/en'), readme: path.join(ROOT, 'README.en.md'), upPrefix: 'docs/en/',
    head: (n) => (n === 'README.md' ? '[← Back to README](../../README.en.md)｜[繁體中文](../README.md)' : `[← Back to README](../../README.en.md)｜[Docs index](README.md)｜[繁體中文](../${n})`),
  },
};
LANGS.ja = {
  dir: path.join(ROOT, 'docs/ja'), readme: path.join(ROOT, 'README.ja.md'), upPrefix: 'docs/ja/',
  head: (n) => (n === 'README.md' ? '[← README に戻る](../../README.ja.md)｜[繁體中文](../README.md)｜[English](../en/README.md)' : `[← README に戻る](../../README.ja.md)｜[ドキュメント一覧](README.md)｜[繁體中文](../${n})｜[English](../en/${n})`),
};
LANGS.ko = {
  dir: path.join(ROOT, 'docs/ko'), readme: path.join(ROOT, 'README.ko.md'), upPrefix: 'docs/ko/',
  head: (n) => (n === 'README.md' ? '[← README로 돌아가기](../../README.ko.md)｜[繁體中文](../README.md)｜[English](../en/README.md)' : `[← README로 돌아가기](../../README.ko.md)｜[문서 목차](README.md)｜[繁體中文](../${n})｜[English](../en/${n})`),
};
const pagesOf = (dir) => fs.readdirSync(dir).filter((n) => n.endsWith('.md'));

for (const [lang, L] of Object.entries(LANGS)) {
  test(`[${lang}] 每份 docs 頁面開頭是「回 README｜文件導覽｜語言切換」`, () => {
    for (const n of pagesOf(L.dir)) {
      // 開頭是 Starlight 要的 frontmatter（title），其後第一行才是導覽列
      const first = fs.readFileSync(path.join(L.dir, n), 'utf8').replace(/^---\n[\s\S]*?\n---\n\n/, '').split('\n')[0];
      assert.equal(first, L.head(n), `${lang}/${n}`);
    }
  });

  test(`[${lang}] README 導覽表與 docs/README.md 一致，且涵蓋全部 docs 頁面`, () => {
    const rows = (file, prefix) => [...fs.readFileSync(file, 'utf8').matchAll(/^\| \[([^\]]+)\]\(([^)]+)\) \| (.+) \|$/gm)]
      .map((m) => [m[2].slice(prefix.length), m[1], m[3]].join('｜'));
    // README 的連結是文件站網址、docs/README.md 的是相對檔名：換成頁面名稱再比
    const page = (u) => (docsSiteTarget(u)?.file ?? u).split(/[\\/]/).at(-1).replace(/\.md$/, '');
    const norm = (rs) => rs.map((r) => { const [u, ...rest] = r.split('｜'); return [page(u), ...rest].join('｜'); });
    const top = norm(rows(L.readme, ''));
    const idx = norm(rows(path.join(L.dir, 'README.md'), ''));
    assert.deepEqual(top, idx);
    const listed = new Set(top.map((r) => r.split('｜')[0] + '.md'));
    assert.deepEqual([...listed].sort(), pagesOf(L.dir).filter((n) => n !== 'README.md').sort());
  });
}
