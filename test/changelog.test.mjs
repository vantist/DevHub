// 更新紀錄與首頁版本號：四語系的 CHANGELOG 要同步，建置後的首頁帶有 package.json 的版本，四語系都有更新紀錄頁與入門指南頁，頁面之間的連結與語言切換都解析得到。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseChangelog, renderInline } from '../scripts/sitegen.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const pkgVersion = JSON.parse(read('package.json')).version;

const LANGS = { zh: ['CHANGELOG.md', ''], en: ['CHANGELOG.en.md', 'en/'], ja: ['CHANGELOG.ja.md', 'ja/'], ko: ['CHANGELOG.ko.md', 'ko/'] };

test('四語系 CHANGELOG 的版本標題與條列數一致，最新版等於 package.json', () => {
  const sig = (f) => parseChangelog(read(f)).map((s) => `${s.version}:${s.items}`);
  const zh = parseChangelog(read('CHANGELOG.md'));
  for (const [lang, [f]] of Object.entries(LANGS)) assert.deepEqual(sig(f), sig('CHANGELOG.md'), lang);
  assert.equal(zh[0].version, pkgVersion);
  // 每個語系的區段內容也要對得上：段落數與程式碼區塊數相同，程式碼區塊原樣不翻
  const shape = (f) => parseChangelog(read(f)).map((s) => `${s.html.filter((h) => h.startsWith('<p>')).length}/${s.html.filter((h) => h.startsWith('<div class="code">')).length}`);
  for (const [lang, [f]] of Object.entries(LANGS)) assert.deepEqual(shape(f), shape('CHANGELOG.md'), lang);
});

test('renderInline 跳脫 HTML、粗體可包住行內程式碼、站內連結指向 GitHub', () => {
  assert.equal(renderInline('**新增 `a<b>`**：x'), '<b>新增 <code>a&lt;b&gt;</code></b>：x');
  assert.equal(renderInline('<script>'), '&lt;script&gt;');
  assert.equal(renderInline('[術語表](docs/glossary.md)'), '<a href="https://github.com/vantist/DevHub/blob/main/docs/glossary.md">術語表</a>');
  assert.equal(renderInline('<https://example.com/a>'), '<a href="https://example.com/a">https://example.com/a</a>');
});

test('renderInline 連結 href 內的 & 保持跳脫，CRLF 輸入可解析', () => {
  assert.equal(renderInline('[x](https://e.com/a?b=1&c=2)'), '<a href="https://e.com/a?b=1&amp;c=2">x</a>');
  const r = parseChangelog('## 1.0.0\r\n\r\n- **新增 a**：x\r\n- b\r\n');
  assert.equal(r.length, 1);
  assert.equal(r[0].version, '1.0.0');
  assert.equal(r[0].items, 2);
});

/** 建置整個網站到暫存目錄，回傳讀頁面的函式與清理函式。 */
function build() {
  const out = fs.mkdtempSync(path.join(ROOT, '.tmp-site-'));
  const r = spawnSync(process.execPath, ['scripts/build-site.mjs', out], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return { out, page: (f) => fs.readFileSync(path.join(out, f), 'utf8'), done: () => fs.rmSync(out, { recursive: true, force: true }) };
}
const NATIVE = { zh: '繁體中文', en: 'English', ja: '日本語', ko: '한국어' };
const rel = (from, to) => path.posix.relative(from, to) || '.';

test('build:site 注入版本，四語系都有首頁、更新紀錄頁與入門指南頁', () => {
  const { page, done } = build();
  try {
    for (const [lang, [, dir]] of Object.entries(LANGS)) {
      for (const f of [`${dir}index.html`, `${dir}changelog/index.html`]) {
        assert.ok(page(f).includes(`v${pkgVersion}`), f);
        assert.ok(!page(f).includes('__VERSION__'), f);
      }
      assert.ok(page(`${dir}changelog/index.html`).includes(`id="v${pkgVersion.replace(/\./g, '-')}"`), lang);
      assert.match(page(`${dir}changelog/index.html`), /class="tag-latest"/, lang);
      assert.ok(!page(`${dir}agents/index.html`).includes('__VERSION__'), lang);
      assert.match(page(`${dir}agents/index.html`), /<a href="\.\/" aria-current="page">/, `${lang} agents 頁首標示目前頁`);
      assert.match(page(`${dir}changelog/index.html`), /<a href="\.\/" aria-current="page">/, `${lang} changelog 頁首標示目前頁`);
      // 首頁版本標籤連到同語系的更新紀錄頁
      assert.match(page(`${dir}index.html`), /<a class="ver" href="changelog\/"/, lang);
      assert.match(page(`${dir}changelog/index.html`), /<a class="ver" href="\.\/"/, lang);
    }
    assert.match(page('changelog/index.html'), /href="\.\.\/#features"/);
    assert.match(page('en/changelog/index.html'), /href="\.\.\/\.\.\/site\.css"/);
    assert.match(page('ja/changelog/index.html'), /CHANGELOG\.ja\.md/);
    assert.match(page('ko/changelog/index.html'), /CHANGELOG\.ko\.md/);
  } finally { done(); }
});

test('build:site 每個子頁的語言切換指向其他三語系的同一頁，標示目前語系，hreflang 齊全', () => {
  const { page, done } = build();
  try {
    for (const slug of ['changelog', 'agents']) {
      for (const [lang, [, dir]] of Object.entries(LANGS)) {
        const html = page(`${dir}${slug}/index.html`), from = `/${dir}${slug}/`;
        const links = [...html.matchAll(/<a class="lang" href="([^"]*)" hreflang="([^"]+)" lang="[^"]+" data-lang-switch( aria-current="true")?>([^<]+)<\/a>/g)];
        assert.equal(links.length, 4, `${lang} ${slug}`);
        assert.deepEqual(links.map((m) => m[4]), Object.values(NATIVE), `${lang} ${slug}`);
        for (const [i, [l2, [, d2]]] of Object.entries(LANGS).entries()) {
          assert.equal(path.posix.resolve(from, links[i][1]), `/${d2}${slug}`, `${lang} → ${l2} ${slug}`);
        }
        assert.deepEqual(links.filter((m) => m[3]).map((m) => m[4]), [NATIVE[lang]], `${lang} ${slug}`);
        assert.ok(html.includes(`<link rel="canonical" href="https://devhub.vantist.dev/${dir}${slug}/">`), `${lang} ${slug}`);
        for (const [, [, d2]] of Object.entries(LANGS)) assert.ok(html.includes(`href="https://devhub.vantist.dev/${d2}${slug}/"`), `${lang} ${slug} hreflang ${d2}`);
        assert.match(html, new RegExp(`<html lang="${{ zh: 'zh-Hant-TW', en: 'en', ja: 'ja', ko: 'ko' }[lang]}">`));
      }
    }
  } finally { done(); }
});

test('build:site 的範例句數與入門指南內容四語系一致，範例句可複製', () => {
  const { page, done } = build();
  try {
    const n = (f) => (page(f).match(/class="q"/g) || []).length;
    assert.ok(n('agents/index.html') >= 10);
    for (const [lang, [, dir]] of Object.entries(LANGS)) assert.equal(n(`${dir}agents/index.html`), n('agents/index.html'), lang);
  } finally { done(); }
});

test('build:site 產出的所有 HTML：站內相對連結與錨點都解析得到，沒有掉到別的語系', () => {
  const { out, done } = build();
  try {
    const htmls = [];
    (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.html') && htmls.push(path.join(d, e.name)); })(out);
    assert.ok(htmls.length >= 12, `頁面數 ${htmls.length}`);
    const ids = new Map();
    const idsOf = (f) => ids.get(f) ?? ids.set(f, new Set([...fs.readFileSync(f, 'utf8').matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))).get(f);
    const errors = [];
    const langOf = (f) => { const r = path.relative(out, f).split(path.sep)[0]; return ['en', 'ja', 'ko'].includes(r) ? r : 'zh'; };
    for (const f of htmls) {
      const html = fs.readFileSync(f, 'utf8'), here = langOf(f), name = path.relative(out, f);
      for (const m of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
        const href = m[1];
        if (/^(https?:|mailto:|data:)/.test(href)) continue;
        const [target, frag] = href.split('#');
        let file = target ? path.resolve(path.dirname(f), target) : f;
        if (target && (target.endsWith('/') || fs.existsSync(file) && fs.statSync(file).isDirectory())) file = path.join(file, 'index.html');
        if (!fs.existsSync(file)) { errors.push(`${name}：連結不存在 ${href}`); continue; }
        if (frag && file.endsWith('.html') && !idsOf(file).has(frag)) errors.push(`${name}：錨點不存在 ${href}`);
        // 語言切換以外的連結不可跳到別的語系的頁面
        const tag = html.slice(html.lastIndexOf('<', m.index), m.index);
        if (!/class="lang"/.test(tag) && file.endsWith('index.html') && langOf(file) !== here) errors.push(`${name}：連到別的語系 ${href}`);
      }
    }
    assert.deepEqual(errors, []);
  } finally { done(); }
});
