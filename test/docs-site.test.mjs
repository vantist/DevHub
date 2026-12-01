// 文件站（docs-site/，Astro Starlight）檢查：四語系頁面齊全、frontmatter 標題與 H1 一致、側欄涵蓋所有頁面，
// 以及文件站相依套件不會進到 plugin 執行期。站內連結與錨點見 test/docs-links.test.mjs（來源）與 docs-site/scripts/check-dist.mjs（建置結果）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pageUrl } from '../docs-site/src/plugins/remark-docs.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
/** 各語系的文件目錄：繁中在 docs/（根語系），其餘在 docs/{en,ja,ko}/。 */
const DIRS = { zh: 'docs', en: 'docs/en', ja: 'docs/ja', ko: 'docs/ko' };
// 日、韓翻譯尚未完成的語系（完成後清空，四語系頁數必須一致）
const PENDING = ['ja', 'ko'];
const pagesOf = (lang) => (fs.existsSync(path.join(ROOT, DIRS[lang])) ? fs.readdirSync(path.join(ROOT, DIRS[lang])).filter((n) => n.endsWith('.md')).sort() : []);

test('四語系文件頁面齊全：頁數與檔名和繁中一致', () => {
  const zh = pagesOf('zh');
  assert.ok(zh.length >= 12, `繁中頁數 ${zh.length}`);
  for (const lang of Object.keys(DIRS).filter((l) => l !== 'zh')) {
    if (PENDING.includes(lang)) continue;
    assert.deepEqual(pagesOf(lang), zh, lang);
  }
});

test('每頁都有 frontmatter title，且與 H1 一致（Starlight 以 title 為標題，GitHub 上看到的是 H1）', () => {
  for (const [lang, dir] of Object.entries(DIRS)) {
    for (const n of pagesOf(lang)) {
      const md = read(`${dir}/${n}`);
      const fm = /^---\ntitle: (".*")\n---\n\n/.exec(md);
      assert.ok(fm, `${dir}/${n} 開頭需要 frontmatter：title`);
      assert.equal(JSON.parse(fm[1]), /^# (.+)$/m.exec(md)[1], `${dir}/${n} 的 title 與 H1 不同`);
    }
  }
});

test('側欄涵蓋所有文件頁面（docs-site/astro.config.mjs）', () => {
  const cfg = read('docs-site/astro.config.mjs');
  const slugs = new Set([...cfg.matchAll(/items: \[([^\]]*)\]/g)].flatMap((m) => [...m[1].matchAll(/'([a-z-]+)'/g)].map((x) => x[1])));
  const expected = pagesOf('zh').map((n) => (n === 'README.md' ? 'index' : n.replace(/\.md$/, '')));
  assert.deepEqual([...slugs].sort(), expected.sort());
});

test('remark 外掛：docs 頁面換成站內網址（各語系前綴、README 為首頁），其餘不是頁面的檔案不會被當成頁面', () => {
  assert.equal(pageUrl('usage.md'), '/docs/usage/');
  assert.equal(pageUrl('README.md'), '/docs/');
  assert.equal(pageUrl(path.join('en', 'usage.md')), '/docs/en/usage/');
  assert.equal(pageUrl(path.join('ko', 'README.md')), '/docs/ko/');
});

test('文件站相依套件獨立在 docs-site/，plugin 執行期與根 package.json 不依賴 Astro', () => {
  const root = JSON.parse(read('package.json'));
  for (const deps of [root.dependencies, root.devDependencies]) assert.equal(Object.keys(deps ?? {}).some((d) => /astro/.test(d)), false);
  const site = JSON.parse(read('docs-site/package.json'));
  assert.equal(site.private, true);
  assert.ok(site.dependencies.astro && site.dependencies['@astrojs/starlight']);
  // 執行期程式碼（伺服器、CLI、hook）不 import 文件站
  for (const dir of ['src', 'bin', 'hooks', 'scripts']) {
    const files = fs.readdirSync(path.join(ROOT, dir), { recursive: true }).filter((f) => /\.m?js$/.test(f));
    for (const f of files) assert.equal(/(?:from|import\(|require\()\s*['"][^'"]*(?:astro|docs-site)/.test(read(`${dir}/${f}`)), false, `${dir}/${f}`);
  }
  assert.ok(read('.gitignore').includes('docs-site/node_modules/'));
});

test('editLink.baseUrl 以 docs-site/ 結尾：Starlight 以相對路徑 ../docs/<頁>.md 拼接，否則「編輯此頁」變成 404', () => {
  assert.match(read('docs-site/astro.config.mjs'), /baseUrl: 'https:\/\/github\.com\/vantist\/DevHub\/edit\/main\/docs-site\/'/);
});
