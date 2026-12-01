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
    assert.equal(/\]\(docs\/(?![^)]*\.png)/.test(md), false, `${f} 的文件連結應是文件站網址（/docs/${f.includes('.ja') ? 'ja' : 'ko'}/）`);
    assert.deepEqual([...md.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((m) => m[1]), [...read('README.en.md').matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((m) => m[1]), `${f} 截圖與英文版相同`);
  }
});

const HOMES = { zh: 'site/index.html', en: 'site/en/index.html', ja: 'site/ja/index.html', ko: 'site/ko/index.html' };
const DIRS = { zh: '', en: 'en/', ja: 'ja/', ko: 'ko/' };
const HTML_LANG = { zh: 'zh-Hant-TW', en: 'en', ja: 'ja', ko: 'ko' };
const NATIVE = { zh: '繁體中文', en: 'English', ja: '日本語', ko: '한국어' };

test('四語系首頁的區塊 id、連結、hreflang 一致，頁首是單一語言選單、指向各語系同一頁，更新紀錄與入門指南連到同語系頁', () => {
  const en = read(HOMES.en);
  const ids = (h) => [...h.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const ext = (h) => [...h.matchAll(/\shref="(https?:\/\/[^"#]+)/g)].map((m) => m[1]).filter((u) => !u.includes('devhub.vantist.dev')).sort();
  for (const [code, file] of Object.entries(HOMES)) {
    const h = read(file);
    if (code !== 'zh') { assert.deepEqual(ids(h).filter((id) => !/^(tab|panel)-/.test(id)), ids(en).filter((id) => !/^(tab|panel)-/.test(id)), code); }
    if (code === 'ja' || code === 'ko') assert.deepEqual(ext(h), ext(en), code);
    assert.match(h, new RegExp(`<html lang="${HTML_LANG[code]}">`));
    assert.ok(h.includes(`<link rel="canonical" href="https://devhub.vantist.dev/${DIRS[code]}">`), code);
    for (const hl of [...Object.values(HTML_LANG), 'x-default']) assert.match(h, new RegExp(`rel="alternate" hreflang="${hl}"`), `${code} ${hl}`);
    // 語言切換是單一選單：一顆按鈕＋四個連結（各以自己的語言顯示），目前語系標 aria-current
    assert.equal([...h.matchAll(/<button[^>]*class="langbtn"[^>]*aria-expanded="false"/g)].length, 1, code);
    const links = [...h.matchAll(/<a class="lang" href="([^"]*)" hreflang="([^"]+)" lang="[^"]+" data-lang-switch( aria-current="true")?>([^<]+)<\/a>/g)];
    assert.deepEqual(links.map((m) => m[2]), Object.values(HTML_LANG), code);
    assert.deepEqual(links.map((m) => m[4]), Object.values(NATIVE), code);
    assert.deepEqual(links.filter((m) => m[3]).map((m) => m[2]), [HTML_LANG[code]], code);
    // 連到各語系首頁（從目前首頁出發的相對路徑）
    const base = path.posix.join('/', DIRS[code]);
    assert.deepEqual(links.map((m) => path.posix.resolve(base, m[1])), Object.values(DIRS).map((d) => `/${d}`.replace(/(.)\/$/, '$1')), code);
    // 更新紀錄、入門指南、版本標籤都在同語系目錄下，不跳到別的語系
    for (const slug of ['changelog/', 'agents/']) assert.ok(h.includes(`href="${slug}"`), `${code} ${slug}`);
    assert.equal(/href="\.\.\/(en|ja|ko)\/(changelog|agents)\//.test(h), false, `${code} 不應連到別的語系的更新紀錄或入門指南`);
    assert.match(h, /<a class="ver" href="changelog\/"/, code);
    assert.match(h, /__VERSION__/);
  }
});

test('四語系入門指南頁的區塊 id、範例句數、連結數一致，且各語系文字沒有混雜', () => {
  const pages = Object.fromEntries(Object.keys(HOMES).map((l) => [l, read(`scripts/pages/agents.${l}.html`)]));
  const ids = (h) => [...h.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const n = (h, re) => (h.match(re) || []).length;
  for (const l of ['zh', 'ja', 'ko']) {
    assert.deepEqual(ids(pages[l]), ids(pages.en), l);
    assert.equal(n(pages[l], /class="q"/g), n(pages.en, /class="q"/g), l);
    assert.equal(n(pages[l], /<li class="say">/g), n(pages.en, /<li class="say">/g), l);
    assert.deepEqual([...pages[l].matchAll(/<pre><code>([\s\S]*?)<\/code><\/pre>/g)].map((m) => m[1]), [...pages.en.matchAll(/<pre><code>([\s\S]*?)<\/code><\/pre>/g)].map((m) => m[1]), `${l} 指令保持原文`);
    assert.equal(n(pages[l], /<a href="https?:/g), n(pages.en, /<a href="https?:/g), `${l} 連結數`);
    assert.match(pages[l], /<h1>[^<]+<\/h1>/, l);
  }
  assert.equal(/[　-鿿]/.test(pages.en), false, '英文入門指南不應殘留中日韓文字');
  for (const l of ['ja', 'ko']) {
    // 日韓版的文件連結指向同語系的文件站（/docs/ja/、/docs/ko/），不是 GitHub 上的檔案
    assert.equal(/blob\/main\/docs\//.test(pages[l]), false, `${l} 文件連結應指向文件站`);
    assert.equal(/\/docs\/(?!(ja|ko)\/)/.test(pages[l]), false, `${l} 文件連結應是 /docs/${l}/`);
    assert.ok(pages[l].includes(`/docs/${l}/`), l);
  }
  assert.equal(/[\u3040-\u30ff]/.test(pages.ko), false, '韓文版不應殘留日文假名');
  assert.equal(/[\uac00-\ud7af]/.test(pages.ja), false, '日文版不應殘留韓文');
  assert.ok(pages.ja.match(/[\u3040-\u30ff]/g).length > 100);
  assert.ok(pages.ko.match(/[\uac00-\ud7af]/g).length > 100);
});

test('四語系的變更紀錄檔都存在，韓文版沒有殘留漢字或日文假名', () => {
  for (const f of ['CHANGELOG.md', 'CHANGELOG.en.md', 'CHANGELOG.ja.md', 'CHANGELOG.ko.md']) assert.ok(fs.existsSync(path.join(ROOT, f)), f);
  assert.equal(/[\u3040-\u30ff\u4e00-\u9fff]/.test(read('CHANGELOG.ko.md')), false);
  assert.equal(/[\uac00-\ud7af]/.test(read('CHANGELOG.ja.md')), false);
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
  const files = ['README.md', 'README.en.md', 'README.ja.md', 'README.ko.md', 'CHANGELOG.md', 'CHANGELOG.en.md', 'CHANGELOG.ja.md', 'CHANGELOG.ko.md', ...['docs', 'docs/en'].flatMap((d) => mdNames(d).map((n) => `${d}/${n}`))];
  const hits = files.filter((f) => /\bagy\b/.test(stripCode(read(f))));
  assert.deepEqual(hits, []);
  for (const f of [...Object.values(HOMES), ...Object.keys(HOMES).map((l) => `scripts/pages/agents.${l}.html`)]) {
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

// 截圖兩套：繁中介面圖（docs/*.png、site/img/*.png）只給繁中頁與 README.md；英文介面圖（docs/images/en/、site/img/en/）給英日韓頁與 README.en／ja／ko 共用。見 docs/development.md「介面截圖」。
const pngsIn = (dir) => fs.readdirSync(path.join(ROOT, dir)).filter((n) => n.endsWith('.png')).sort();
const imageRefs = (file) => {
  const text = read(file), dir = path.posix.dirname(file);
  const refs = [...text.matchAll(/!\[[^\]]*\]\(([^)\s]+\.png)\)/g), ...text.matchAll(/\ssrc="([^"]+\.png)"/g)].map((m) => m[1]);
  return refs.filter((r) => !/^https?:/.test(r)).map((r) => path.posix.normalize(path.posix.join(dir, r)));
};
const EN_DIRS = ['docs/images/en/', 'site/img/en/'];
const ZH_PAGES = ['README.md', 'site/index.html', ...mdNames('docs').map((n) => `docs/${n}`)];
const NON_ZH_PAGES = [...['en', 'ja', 'ko'].map((l) => `site/${l}/index.html`), 'README.en.md', 'README.ja.md', 'README.ko.md', ...['en', 'ja', 'ko'].flatMap((l) => mdNames(`docs/${l}`).map((n) => `docs/${l}/${n}`))];

test('截圖：每張繁中截圖都有對應的英文版', () => {
  const missing = [];
  for (const [zh, en] of [['docs', 'docs/images/en'], ['site/img', 'site/img/en']]) {
    for (const n of pngsIn(zh)) if (!fs.existsSync(path.join(ROOT, en, n))) missing.push(`${zh}/${n} → ${en}/${n}`);
  }
  assert.deepEqual(missing, []);
});

test('截圖：英日韓頁面與 README 只引用英文介面截圖，所有引用的圖都存在', () => {
  const bad = [];
  for (const f of NON_ZH_PAGES) {
    for (const ref of imageRefs(f)) {
      if (!fs.existsSync(path.join(ROOT, ref))) bad.push(`${f}：找不到 ${ref}`);
      else if (!EN_DIRS.some((d) => ref.startsWith(d))) bad.push(`${f}：引用繁中截圖 ${ref}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('截圖：繁中頁面與 README.md 不引用英文截圖，英文截圖都有被使用', () => {
  const bad = [], used = new Set(NON_ZH_PAGES.flatMap(imageRefs));
  for (const f of ZH_PAGES) for (const ref of imageRefs(f)) if (EN_DIRS.some((d) => ref.startsWith(d))) bad.push(`${f}：引用英文截圖 ${ref}`);
  assert.deepEqual(bad, []);
  // 沒人引用的英文圖代表漏改或殘留（site/img/en 是首頁圖庫，與 docs/images/en 一一對應，不在此檢查）
  const unused = pngsIn('docs/images/en').map((n) => `docs/images/en/${n}`).filter((p) => !used.has(p));
  assert.deepEqual(unused, []);
});

test('日文、韓文文件沒有彼此的文字混雜（日文版無諺文、韓文版無假名），術語表除外', () => {
  // 例外：語系名稱、更新紀錄格式說明裡並列的各語系範例字串、目錄的「・」分隔符
  const strip = (t) => t.replace(/한국어|繁體中文|…재시작해야 합니다/g, '');
  for (const n of mdNames('docs/ja').filter((x) => x !== 'glossary.md')) assert.equal(/[\uac00-\ud7af]/.test(strip(read(`docs/ja/${n}`))), false, `docs/ja/${n} 不應有韓文`);
  for (const n of mdNames('docs/ko').filter((x) => x !== 'glossary.md')) assert.equal(/[\u3040-\u30ff]/.test(read(`docs/ko/${n}`).replace(/[・…再起動が必要]/g, '')), false, `docs/ko/${n} 不應有日文假名`);
});
