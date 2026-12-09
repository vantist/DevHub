// 管理介面多語系檢查：四個語系檔 key 與參數一致、程式用到的 key 都存在、介面沒有殘留寫死的中文。維護規則見 docs/development.md「介面多語系」。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DICTS, LANGS, t, setLang, getLang, detectLang, isLang, has } from '../src/ui/i18n.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const base = (k) => k.replace(/\.one$/, '');
const keysOf = (d) => [...new Set(Object.keys(d).map(base))].sort();
const params = (s) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();
const UI_FILES = ['src/ui/index.html', 'src/ui/stackstate.mjs', 'src/ui/headerstate.mjs', 'src/ui/notify.mjs', 'src/ui/toastq.mjs', 'src/ui/svcinfo.mjs'];

test('四個語系檔的 key 集合一致（缺 key 或多 key 都失敗）', () => {
  assert.deepEqual(LANGS.map((l) => l.code), ['zh-TW', 'en', 'ja', 'ko']);
  const ref = keysOf(DICTS['zh-TW']);
  for (const { code } of LANGS) {
    const ks = keysOf(DICTS[code]);
    assert.deepEqual(ref.filter((k) => !ks.includes(k)), [], `${code} 缺少的 key`);
    assert.deepEqual(ks.filter((k) => !ref.includes(k)), [], `${code} 多出的 key`);
  }
});

test('每個 key 的 {參數} 在四個語系一致，且沒有空字串', () => {
  const bad = [];
  for (const k of Object.keys(DICTS['zh-TW'])) {
    for (const { code } of LANGS) {
      const v = DICTS[code][k];
      if (v === undefined) continue; // .one 只有英文需要
      if (typeof v !== 'string' || !v.trim()) bad.push(`${code}:${k} 空白`);
      else if (params(v).join() !== params(DICTS['zh-TW'][k]).join()) bad.push(`${code}:${k} 參數 ${params(v)} ≠ ${params(DICTS['zh-TW'][k])}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('程式碼與 HTML 用到的 key 都存在於語系檔', () => {
  const missing = [];
  for (const f of UI_FILES) {
    const s = read(f), used = new Set();
    for (const m of s.matchAll(/\bt\('([\w.-]+)'/g)) used.add(m[1]);
    for (const m of s.matchAll(/data-i18n="([\w.-]+)"/g)) used.add(m[1]);
    for (const m of s.matchAll(/data-i18n-attr="([^"]+)"/g)) for (const p of m[1].split(',')) used.add(p.split(':')[1]);
    for (const m of s.matchAll(/\bt\([^'`)]*\?\s*'([\w.-]+)'\s*:\s*'([\w.-]+)'/g)) { used.add(m[1]); used.add(m[2]); } // t(cond ? 'a' : 'b')
    for (const k of used) if (!(k in DICTS['zh-TW'])) missing.push(`${f}: ${k}`);
  }
  assert.deepEqual(missing, []);
});

test('動態組出來的 key（狀態、動作、步驟、通知檢查）都有翻譯', () => {
  const need = ['running', 'starting', 'building', 'occupied', 'stopping', 'stopped', 'partial'].map((x) => `status.${x}`)
    .concat(['pending', 'starting', 'stopping', 'waiting'].map((x) => `step.${x}`), ['same-worktree', 'occupied', 'protected', 'keep-existing'].map((x) => `step.skip.${x}`))
    .concat(['macos', 'focus', 'site', 'fullscreen'].map((x) => `notify.check.${x}`))
    .concat(['localhost', 'ok', 'blocked', 'negCache', 'noA', 'wrongA', 'unknown'].map((x) => `tls.res.${x}`), ['hostsWin', 'hostsUnix', 'setIpOff', 'setIpWait', 'setIpFailed', 'addA'].map((x) => `tls.hint.${x}`), ['resolve', 'duckdnsToken', 'setIp'].map((x) => `tls.chk.name.${x}`), ['duckdnsToken', 'setIp', 'setIpFail', 'setIpLive', 'setIpSlow'].map((x) => `tls.chk.${x}`)); // 測試連線結果依 code 組句
  // 稽核動作：伺服器 AUDIT 與操作（devhub.mjs）用到的 action 名稱
  const src = read('src/server/main.mjs');
  const actions = new Set([...src.matchAll(/action:\s*'([\w.-]+)'/g)].map((m) => m[1]));
  for (const a of actions) if (!['build-only', 'conflict'].includes(a)) need.push(`act.${a}`); // 這兩個是操作結果／衝突物件的 action，不是稽核動作
  assert.deepEqual(need.filter((k) => !(k in DICTS['zh-TW'])), []);
});

// 允許清單：這些行的中文是資料或通訊協定，不是要顯示的字串
const ALLOW = [
  /專案：/, // 伺服器作業（job）名稱的前綴，是識別字不是顯示文字
  /const ERR_FIELDS = /, // 比對伺服器（繁體中文）錯誤訊息中提到的欄位
  /\[\\s,，、\]/, // restartAt 分隔符：接受全形逗號與頓號
];
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

test('介面程式碼沒有殘留寫死的中文字串（註解除外）', () => {
  const hits = [];
  for (const f of UI_FILES) {
    stripComments(read(f)).split('\n').forEach((line, i) => {
      if (/[　-〿＀-￯一-鿿]/.test(line) && !ALLOW.some((re) => re.test(line))) hits.push(`${f}:${i + 1}: ${line.trim().slice(0, 100)}`);
    });
  }
  assert.deepEqual(hits, []);
});

test('英文語系沒有殘留中日韓文字；繁中語系沒有大陸用語與簡體字', () => {
  assert.deepEqual(Object.entries(DICTS.en).filter(([, v]) => /[　-〿＀-￯一-鿿가-힯]/.test(v)).map(([k]) => k), []);
  const MAINLAND = ['默認', '配置', '軟件', '服務器', '端口', '進程', '信息', '運行', '視頻', '緩存', '數據', '鏈接', '優化', '支持', '創建', '登錄', '加載', '調用', '用戶'];
  const text = Object.values(DICTS['zh-TW']).join('\n');
  assert.deepEqual(MAINLAND.filter((w) => text.includes(w)), []);
  assert.equal(/[们这个为开关与实应务对请说过还时没间点终须动复览构议设读词语证认让该选项]/.test(text), false);
});

test('t()：參數代入、複數、缺 key 退回 zh-TW 再退回 key', () => {
  try {
    setLang('en');
    assert.equal(t('cert.daysLeft', { n: 1 }), ' (1 day left)');
    assert.equal(t('cert.daysLeft', { n: 5 }), ' (5 days left)');
    assert.equal(t('btn.start'), 'Start');
    assert.equal(t('no.such.key'), 'no.such.key');
    assert.equal(t('upd.newVersion', { v: '1.2.3' }), 'New version 1.2.3 available');
    setLang('ja');
    assert.equal(t('cert.daysLeft', { n: 1 }), '（残り1日）'); // 日文沒有單數形
    setLang('xx'); // 不認得的語言：忽略
    assert.equal(getLang(), 'ja');
    setLang('zh-TW');
    assert.equal(t('btn.start'), '啟動');
    assert.equal(t('claim.heldItem', { actor: 'agent', service: 'web' }), 'agent 保留了 web');
    assert.equal(has('act.start'), true);
    assert.equal(has('act.nope'), false);
  } finally { setLang('zh-TW'); }
});

test('detectLang：依瀏覽器語言清單對應，中文歸 zh-TW，都不認得用 en', () => {
  assert.equal(detectLang(['ja-JP', 'en']), 'ja');
  assert.equal(detectLang(['ko']), 'ko');
  assert.equal(detectLang(['zh-CN']), 'zh-TW');
  assert.equal(detectLang(['zh-Hant-TW']), 'zh-TW');
  assert.equal(detectLang(['fr-FR', 'en-US']), 'en');
  assert.equal(detectLang(['fr', 'de']), 'en');
  assert.equal(detectLang([]), 'en');
  assert.equal(isLang('ko'), true);
  assert.equal(isLang('fr'), false);
});

test('語言切換與 <html lang>：選單用各語言自己的名稱，頁面設定 lang 並記在 localStorage', () => {
  assert.deepEqual(LANGS.map((l) => l.label), ['繁體中文', 'English', '日本語', '한국어']);
  const html = read('src/ui/index.html');
  assert.match(html, /<select id="lang"/);
  assert.match(html, /document\.documentElement\.lang = LANGS\.find/);
  assert.match(html, /localStorage\.setItem\(LANG_KEY/);
  assert.match(html, /detectLang\(navigator\.languages\)/);
});

test('介面資產清單包含 i18n 模組與四個語系檔（伺服器才提供得出去）', async () => {
  const { ADMIN_ASSETS } = await import('../src/shared/lib.mjs');
  for (const f of ['i18n.mjs', 'i18n/zh-TW.mjs', 'i18n/en.mjs', 'i18n/ja.mjs', 'i18n/ko.mjs']) assert.deepEqual(ADMIN_ASSETS[`/ui/${f}`]?.[0], `src/ui/${f}`);
});

test('伺服器 HttpError 帶的 code 都有 err.<code> 翻譯，且 message 仍是繁體中文（CLI／MCP 不受影響）', () => {
  const src = read('src/server/main.mjs');
  const codes = [...src.matchAll(/new HttpError\([^;\n]*\{ code: '(\w+)'/g)].map((m) => m[1]);
  assert.ok(codes.length >= 8);
  assert.deepEqual([...new Set(codes)].filter((c) => !(`err.${c}` in DICTS['zh-TW'])), []);
  // 繁中語系檔的 err.* 必須與伺服器 message 同文，前端在 zh-TW 時顯示的就是原訊息
  for (const m of src.matchAll(/new HttpError\(\d+, `([^`]*)`, \{ code: '(\w+)', params: \{ ([^}]*) \} \}/g)) {
    const msg = m[1].replace(/\$\{[^}]*\}/g, '{}'), tpl = DICTS['zh-TW'][`err.${m[2]}`].replace(/\{\w+\}/g, '{}');
    assert.equal(tpl, msg, m[2]);
  }
});

test('設定面板套用：主機變更（newUrl）與 token、本機 CA 走同一個收尾（清 token、重抓 /api/tls、設 ok），不提早 return', () => {
  const html = read('src/ui/index.html');
  const apply = html.slice(html.indexOf("const r = await tlRun('/api/tls/apply'"), html.indexOf('closeTls();', html.indexOf("const r = await tlRun('/api/tls/apply'")));
  assert.doesNotMatch(apply, /newUrl\)[^\n]*return renderTls/); // 舊寫法：newUrl 直接 return，跳過收尾
  assert.match(apply, /if \(r\.newUrl\) tl\.checks = /);
  assert.match(apply, /if \(touched \|\| r\.newUrl \|\| tl\.f\.mode === 'local-ca'\)/);
  for (const need of ["call('GET', '/api/tls')", 'tl.tok = {}', 'tl.clear = {}', 'tl.ok =', 'render.force = true; load()']) assert.ok(apply.includes(need), need);
});

test('Proxy popover：憑證與監聽錯誤依 code 用語系文字，不顯示寫死的中文', () => {
  const html = read('src/ui/index.html');
  const start = html.indexOf('function proxyPop(p) {');
  const src = html.slice(start, html.indexOf('\n}\n', start) + 2);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&${c.charCodeAt(0)};`);
  const proxyPop = new Function('t', 'esc', `${src}; return proxyPop;`)(t, esc);
  const p = { enabled: true, host: 'dev.example.com', httpsPort: 443, https: { listening: true }, http: { listening: true }, phase: 'ready',
    certs: [{ host: 'share.example.dev', error: '憑證未涵蓋', code: 'uncovered' }, { host: 'artifacts.example.dev', error: '尚未申請憑證（執行續期會再申請）', code: 'notIssued' }],
    listeners: [{ port: 8443, state: 'in-use', code: 'inUse', holders: ['caddy(pid 42)'], error: '8443 已被占用：caddy(pid 42)（是否有其他反向代理，例如 Caddy、nginx，還在執行？）' }] };
  const prev = getLang();
  try {
    for (const { code } of LANGS) {
      setLang(code);
      const out = proxyPop(p);
      assert.ok(out.includes(t('proxy.cert.uncovered')) && out.includes(t('proxy.cert.notIssued')) && out.includes(t('proxy.inUse')), code);
      assert.match(out, /caddy\(pid 42\)/);
      if (code !== 'zh-TW') assert.doesNotMatch(out, /憑證未涵蓋|尚未申請|已被占用/, `${code} 不可出現寫死的中文`);
    }
  } finally { setLang(prev); }
});
