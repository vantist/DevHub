// i18n 維護檢查：繁體中文為主，英文必須同步；漏翻、用語殘留、語言切換壞掉時失敗。維護規則見 docs/development.md「文件多語系」。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const mdNames = (dir) => fs.readdirSync(path.join(ROOT, dir)).filter((n) => n.endsWith('.md')).sort();
const stripCode = (s) => s.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '').replace(/`[^`\n]*`/g, '');

test('每份 docs/*.md 都有 docs/en/ 同名英文檔，反之亦然', () => {
  assert.deepEqual(mdNames('docs/en'), mdNames('docs'));
});

test('兩語系的導覽表順序一致', () => {
  const pages = (file) => [...read(file).matchAll(/^\| \[[^\]]+\]\(([^)]+)\) \|/gm)].map((m) => path.basename(m[1]));
  assert.deepEqual(pages('README.en.md'), pages('README.md'));
});

test('介紹首頁兩語系的區塊 id、外部連結數與語言切換一致', () => {
  const zh = read('site/index.html'), en = read('site/en/index.html');
  const ids = (h) => [...h.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]).filter((id) => !/^(tab|panel)-/.test(id));
  assert.deepEqual(ids(en), ids(zh));
  // 站內連結（devhub.vantist.dev）與文件連結（/docs/）依語系不同，其餘外部連結必須一致
  const ext = (h) => [...h.matchAll(/\shref="(https?:\/\/[^"#]+)/g)].map((m) => m[1]).filter((u) => !u.includes('/docs/') && !u.includes('devhub.vantist.dev')).sort();
  assert.deepEqual(ext(en), ext(zh));
  const secs = (h) => [...h.matchAll(/<section id="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(secs(en), secs(zh));
  assert.match(zh, /<html lang="zh-Hant-TW">/);
  assert.match(en, /<html lang="en">/);
  assert.match(zh, /<a class="lang" href="en\/"[^>]*data-lang-switch>English<\/a>/);
  assert.match(en, /<a class="lang" href="\.\.\/"[^>]*data-lang-switch>繁體中文<\/a>/);
  for (const [h, self] of [[zh, 'https://devhub.vantist.dev/'], [en, 'https://devhub.vantist.dev/en/']]) {
    assert.ok(h.includes(`<link rel="canonical" href="${self}">`));
    for (const hl of ['zh-Hant-TW', 'en', 'x-default']) assert.match(h, new RegExp(`rel="alternate" hreflang="${hl}"`));
  }
  assert.equal(/[　-鿿]/.test(en.replace(/繁體中文|日本語|한국어/g, '')), false, '英文首頁不應殘留中文');
});

// 簡體字與大陸用語；術語表本身要列出這些詞，所以排除。見 docs/glossary.md「避免的大陸用語」
const MAINLAND = ['默認', '配置', '軟件', '服務器', '端口', '進程', '信息', '運行', '視頻', '緩存', '數據', '鏈接', '優化', '支持', '創建', '登錄', '加載', '調用'];
// 「項目」作 item 是台灣用法（例如「刻意排除的項目」），只有指 project 時才錯，無法機器判斷，靠術語表與審稿；「用戶端」是 client 的台灣用法
const MAINLAND_RE = [/用戶(?!端)/, /項目(?=管理|名稱|路徑|目錄)/];
const SIMPLIFIED = /[们这个为开关与实应务对请说过还时没间点终须动复览构议设读词语证认让该选项]/;

test('四份 README 頂端都列出四種語言，日韓 README 的 docs 連結指向英文文件、截圖與英文版共用', () => {
  const bar = (f) => read(f).split('\n')[2];
  const names = ['繁體中文', 'English', '日本語', '한국어'];
  for (const f of ['README.md', 'README.en.md', 'README.ja.md', 'README.ko.md']) {
    for (const n of names) assert.ok(bar(f).includes(n), `${f} ${n}`);
    for (const l of ['README.md', 'README.en.md', 'README.ja.md', 'README.ko.md']) if (l !== f) assert.ok(bar(f).includes(`(${l})`), `${f} → ${l}`);
  }
  for (const f of ['README.ja.md', 'README.ko.md']) {
    const md = read(f);
    assert.equal(/\]\(docs\/(?!en\/|[^)]*\.png)/.test(md), false, `${f} 的 docs 連結應指向 docs/en/`);
    assert.deepEqual([...md.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((m) => m[1]), [...read('README.en.md').matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((m) => m[1]), `${f} 截圖與英文版相同`);
  }
});

test('日文、韓文首頁與英文首頁的區塊 id、連結、語言切換、hreflang 一致，更新紀錄與入門指南導向英文頁', () => {
  const en = read('site/en/index.html'), zh = read('site/index.html');
  const ids = (h) => [...h.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const ext = (h) => [...h.matchAll(/\shref="(https?:\/\/[^"#]+)/g)].map((m) => m[1]).filter((u) => !u.includes('devhub.vantist.dev')).sort();
  const langs = ['zh-Hant-TW', 'en', 'ja', 'ko'];
  for (const [code, html] of [['ja', 'ja'], ['ko', 'ko']]) {
    const h = read(`site/${code}/index.html`);
    assert.deepEqual(ids(h), ids(en), code);
    assert.deepEqual(ext(h), ext(en), code);
    assert.match(h, new RegExp(`<html lang="${html}">`));
    assert.ok(h.includes(`<link rel="canonical" href="https://devhub.vantist.dev/${code}/">`), code);
    for (const hl of [...langs, 'x-default']) assert.match(h, new RegExp(`rel="alternate" hreflang="${hl}"`), `${code} ${hl}`);
    // 語言切換列出其餘三種語言；更新紀錄、入門指南連到英文頁並標示
    assert.equal([...h.matchAll(/<a class="lang"[^>]*data-lang-switch>/g)].length, 3, code);
    assert.match(h, /href="\.\.\/en\/changelog\/"/);
    assert.match(h, /href="\.\.\/en\/agents\/"/);
    assert.equal(h.includes('href="changelog/"') || h.includes('href="agents/"'), false, code);
    assert.match(h, /__VERSION__/);
  }
  for (const [name, h] of [['zh', zh], ['en', en]]) {
    for (const hl of ['ja', 'ko']) assert.match(h, new RegExp(`rel="alternate" hreflang="${hl}"`), `${name} ${hl}`);
    assert.match(h, /data-lang-switch>日本語<\/a>/, name);
    assert.match(h, /data-lang-switch>한국어<\/a>/, name);
  }
});

test('繁體中文文件與介紹首頁沒有大陸用語與簡體字', () => {
  const files = ['README.md', 'CHANGELOG.md', 'site/index.html', ...mdNames('docs').filter((n) => n !== 'glossary.md').map((n) => `docs/${n}`)];
  const hits = [];
  for (const f of files) {
    const text = read(f);
    for (const w of MAINLAND) if (text.includes(w)) hits.push(`${f}：${w}`);
    for (const re of MAINLAND_RE) if (re.test(text)) hits.push(`${f}：${re}`);
    const m = text.match(SIMPLIFIED);
    if (m) hits.push(`${f}：簡體字 ${m[0]}`);
  }
  assert.deepEqual(hits, []);
});

test('敘述文字用 Antigravity，agy 只出現在指令、程式碼或路徑', () => {
  const files = ['README.md', 'README.en.md', 'README.ja.md', 'README.ko.md', 'CHANGELOG.md', 'CHANGELOG.en.md', ...['docs', 'docs/en'].flatMap((d) => mdNames(d).map((n) => `${d}/${n}`))];
  const hits = files.filter((f) => /\bagy\b/.test(stripCode(read(f))));
  assert.deepEqual(hits, []);
  for (const f of ['site/index.html', 'site/en/index.html', 'site/ja/index.html', 'site/ko/index.html']) {
    const prose = read(f).replace(/<pre>[\s\S]*?<\/pre>/g, '').replace(/<code>[^<]*<\/code>/g, '');
    assert.equal(/\bagy\b/.test(prose), false, f);
  }
});

test('日文、韓文首頁的 HTML 標籤成對、屬性值使用雙引號且不含裸雙引號', () => {
  const VOID = new Set(['meta', 'link', 'img', 'br', 'hr', 'input', 'path', 'source']);
  for (const f of ['site/ja/index.html', 'site/ko/index.html']) {
    const html = read(f).replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '<$1></$1>');
    assert.equal(html.includes('<!--'), false, `${f} 不使用 HTML 註解`);
    const stack = [];
    for (const m of html.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g)) {
      const [, close, name, attrs] = m, tag = name.toLowerCase();
      // 屬性值必須以成對雙引號包住（未跳脫的 " 會讓值提早結束，留下裸字詞）
      assert.equal(/["=']/.test(attrs.replace(/\s[\w:-]+="[^"]*"/g, '')), false, `${f} 屬性引號：${m[0].slice(0, 80)}`);
      if (VOID.has(tag) || attrs.trimEnd().endsWith('/')) continue;
      if (!close) { stack.push(tag); continue; }
      assert.equal(stack.pop(), tag, `${f} 標籤未成對：</${tag}>`);
    }
    assert.deepEqual(stack, [], f);
    assert.equal(/>\s*[a-z]+>\s*</.test(html), false, `${f} 疑似殘缺的結尾標籤`);
  }
});
