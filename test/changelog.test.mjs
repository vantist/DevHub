// 更新紀錄與首頁版本號：兩語系的 CHANGELOG 要同步，建置後的首頁帶有 package.json 的版本並有更新紀錄頁。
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

test('CHANGELOG.md 與 CHANGELOG.en.md 的版本標題與條列數一致，最新版等於 package.json', () => {
  const zh = parseChangelog(read('CHANGELOG.md')), en = parseChangelog(read('CHANGELOG.en.md'));
  const sig = (l) => l.map((s) => `${s.version}:${s.items}`);
  assert.deepEqual(sig(en), sig(zh));
  assert.equal(zh[0].version, pkgVersion);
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

test('build:site 注入版本並產生兩語系的更新紀錄頁，連結與語言切換可解析', () => {
  const out = fs.mkdtempSync(path.join(ROOT, '.tmp-site-'));
  try {
    const r = spawnSync(process.execPath, ['scripts/build-site.mjs', out], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const page = (f) => fs.readFileSync(path.join(out, f), 'utf8');
    for (const f of ['index.html', 'en/index.html', 'changelog/index.html', 'en/changelog/index.html']) {
      assert.ok(page(f).includes(`v${pkgVersion}`), f);
      assert.ok(!page(f).includes('__VERSION__'), f);
    }
    assert.match(page('changelog/index.html'), /href="\.\.\/en\/changelog\/"[^>]*>English/);
    assert.match(page('en/changelog/index.html'), /href="\.\.\/\.\.\/changelog\/"[^>]*>繁體中文/);
    assert.match(page('en/changelog/index.html'), /href="\.\.\/\.\.\/site\.css"/);
    assert.match(page('changelog/index.html'), /href="\.\.\/#features"/);
    assert.ok(page('changelog/index.html').includes(`id="v${pkgVersion.replace(/\./g, '-')}"`));
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('build:site 產生兩語系的入門指南頁，頁首標示目前頁、語言切換與範例句齊全', () => {
  const out = fs.mkdtempSync(path.join(ROOT, '.tmp-site-'));
  try {
    const r = spawnSync(process.execPath, ['scripts/build-site.mjs', out], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const page = (f) => fs.readFileSync(path.join(out, f), 'utf8');
    assert.match(page('agents/index.html'), /href="\.\.\/en\/agents\/"[^>]*>English/);
    assert.match(page('en/agents/index.html'), /href="\.\.\/\.\.\/agents\/"[^>]*>繁體中文/);
    for (const f of ['agents/index.html', 'en/agents/index.html']) {
      assert.match(page(f), /<a href="\.\/" aria-current="page">/, f);
      assert.ok(!page(f).includes('__VERSION__'), f);
    }
    // 兩語系的範例句數量一致
    const n = (f) => (page(f).match(/class="q"/g) || []).length;
    assert.ok(n('agents/index.html') >= 10);
    assert.equal(n('en/agents/index.html'), n('agents/index.html'));
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});
