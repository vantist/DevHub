// 更新紀錄與首頁版本號：四語系的 CHANGELOG 要同步，建置後的首頁帶有 package.json 的版本，四語系都有更新紀錄頁與入門指南頁，頁面之間的連結與語言切換都解析得到。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseChangelog, renderInline, loadPrRefs } from '../scripts/sitegen.mjs';
import { changelogSections, describeChange } from '../src/cli/pluginupdate.mjs';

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

test('四語系 CHANGELOG：版本標題帶發布日期且各語系一致，每一條都附 commit 或 PR 連結，不寫內部實作細節', () => {
  const heads = (f) => read(f).split(/\r?\n/).filter((l) => l.startsWith('## '));
  for (const h of heads('CHANGELOG.md')) assert.match(h, /^## \d+\.\d+\.\d+ — \d{4}-\d{2}-\d{2}$/, h);
  const dates = parseChangelog(read('CHANGELOG.md')).map((s) => s.date);
  assert.ok(dates.every((d, i) => i === dates.length - 1 || d >= dates[i + 1]), '日期由新到舊');
  for (const [lang, [f]] of Object.entries(LANGS)) {
    assert.deepEqual(heads(f), heads('CHANGELOG.md'), lang);
    const items = read(f).split(/\r?\n/).filter((l) => l.startsWith('- '));
    for (const l of items) {
      assert.match(l, /\(\[`[0-9a-f]{7}`\]\(https:\/\/github\.com\/vantist\/DevHub\/commit\/([0-9a-f]{7})\)\)$|\(#\d+\)$/, `${lang} 條目結尾要附 commit 連結或 (#PR)：${l.slice(0, 50)}`);
      const m = /commit\/([0-9a-f]{7})\)\)$/.exec(l);
      if (m) assert.match(l, new RegExp(`\\\[\`${m[1]}\`\\\]`), `${lang} 連結文字與網址的 hash 一致`);
    }
    assert.ok(!/coreVersion|schemaVersion/.test(read(f)), `${lang} 更新紀錄不寫 coreVersion 等實作細節`);
  }
});

test('四語系各版本的「需要重啟」判斷一致（describeChange().restart），且與繁中的升級須知相符', () => {
  const restarts = (f) => changelogSections(read(f)).map((s) => `${s.version}:${describeChange(s).restart}`);
  const zh = restarts('CHANGELOG.md');
  assert.ok(zh.some((x) => x.endsWith(':true')) && zh.some((x) => x.endsWith(':false')));
  for (const [lang, [f]] of Object.entries(LANGS)) assert.deepEqual(restarts(f), zh, lang);
});

test('renderInline 的 (#PR)：查得到 commit 就連到短 hash，否則連到 PR 頁；loadPrRefs 從 git log 對照', () => {
  assert.equal(renderInline('x (#30)', new Map([['30', 'abc1234']])), 'x (<a href="https://github.com/vantist/DevHub/commit/abc1234"><code>abc1234</code></a>)');
  assert.equal(renderInline('x (#30)'), 'x (<a href="https://github.com/vantist/DevHub/pull/30">#30</a>)');
  assert.equal(renderInline('`(#30)`'), '<code>(#30)</code>', '行內程式碼裡不轉換');
  const refs = loadPrRefs(ROOT);
  assert.ok(refs instanceof Map);
  for (const [n, h] of refs) assert.match(`${n} ${h}`, /^\d+ [0-9a-f]{7}$/);
  assert.equal(loadPrRefs(fs.mkdtempSync(path.join(os.tmpdir(), 'no-git-'))).size, 0, '不是 git 目錄時回空表');
});

test('parseChangelog 解析版本日期，舊的無日期標題與 Keep a Changelog 格式也可', () => {
  const r = parseChangelog('## 1.2.0 — 2026-12-01\n\n- a (#5)\n\n## [1.1.0] - 2026-11-30\n\n- b\n\n## 1.0.0\n\n- c\n', new Map([['5', 'abc1234']]));
  assert.deepEqual(r.map((s) => [s.version, s.date, s.items]), [['1.2.0', '2026-12-01', 1], ['1.1.0', '2026-11-30', 1], ['1.0.0', null, 1]]);
  assert.ok(r[0].html.join('').includes('commit/abc1234'));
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
      assert.match(page(`${dir}changelog/index.html`), /<time class="rel-date" datetime="\d{4}-\d{2}-\d{2}">/, `${lang} 更新紀錄頁顯示發布日期`);
      assert.match(page(`${dir}changelog/index.html`), /<a href="https:\/\/github\.com\/vantist\/DevHub\/commit\/[0-9a-f]{7}"><code>/, `${lang} 更新紀錄頁有 commit 連結`);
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
        if (target.startsWith('/docs/')) continue; // 文件站由 build:docs 另行建置與檢查
        let file = target ? path.resolve(path.dirname(f), target) : f;
        // 文件站（/docs/）由 build:docs 另行建置，連結由 docs-site/scripts/check-dist.mjs 與 test/docs-links.test.mjs 檢查
        if (path.relative(out, file).split(path.sep)[0] === 'docs') continue;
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
