import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { THEME_KEY, THEMES, normalizeTheme, readTheme, writeTheme, applyTheme } from '../src/ui/theme.mjs';
import { DICTS } from '../src/ui/i18n.mjs';

const mem = () => { const m = new Map(); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const root = () => ({ dataset: {} });

test('normalizeTheme：只認 light／dark，其餘（含壞資料）一律是系統', () => {
  assert.equal(normalizeTheme('light'), 'light');
  assert.equal(normalizeTheme('dark'), 'dark');
  for (const v of ['system', '', null, undefined, 'Dark', 'blue', 1]) assert.equal(normalizeTheme(v), 'system');
  assert.deepEqual(THEMES.map((x) => x.value), ['system', 'light', 'dark']);
});

test('readTheme／writeTheme：預設系統；選 light／dark 記住、選回系統移除鍵', () => {
  const s = mem();
  assert.equal(readTheme(s), 'system');
  assert.equal(writeTheme(s, 'dark'), true);
  assert.equal(s.m.get(THEME_KEY), 'dark');
  assert.equal(readTheme(s), 'dark');
  writeTheme(s, 'light'); assert.equal(readTheme(s), 'light');
  writeTheme(s, 'system'); assert.equal(s.m.has(THEME_KEY), false);
  s.setItem(THEME_KEY, 'garbage'); assert.equal(readTheme(s), 'system');
});

test('儲存空間不存在或丟例外：讀取退回系統、寫入回傳 false 不丟例外', () => {
  const bad = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); }, removeItem() { throw new Error('denied'); } };
  assert.equal(readTheme(bad), 'system');
  assert.equal(writeTheme(bad, 'dark'), false);
  assert.equal(writeTheme(bad, 'system'), false);
  assert.equal(readTheme(null), 'system');
  assert.equal(writeTheme(null, 'dark'), true); // 沒有儲存空間：本次有效即可
});

test('applyTheme：light／dark 設 data-theme，系統移除（交給 prefers-color-scheme 即時跟隨）', () => {
  const r = root();
  assert.equal(applyTheme(r, 'dark'), 'dark'); assert.equal(r.dataset.theme, 'dark');
  assert.equal(applyTheme(r, 'light'), 'light'); assert.equal(r.dataset.theme, 'light');
  assert.equal(applyTheme(r, 'system'), 'system'); assert.equal('theme' in r.dataset, false);
  assert.equal(applyTheme(r, 'bogus'), 'system'); assert.equal('theme' in r.dataset, false);
});

test('管理介面：<head> 先於樣式表套用已存外觀（防閃）、鍵與 theme.mjs 一致、按鈕接上 popover', () => {
  const html = fs.readFileSync(new URL('../src/ui/index.html', import.meta.url), 'utf8');
  const head = html.indexOf(`localStorage.getItem('${THEME_KEY}')`);
  assert.ok(head > 0 && head < html.indexOf('href="ui/tokens.css"'), '行內小段程式要在樣式表之前');
  assert.match(html, /th==='light'\|\|th==='dark'/);
  assert.match(html, /id="pillTheme"[^>]*data-pop="Theme"/);
  assert.match(html, /const POPS = \[[^\]]*'Theme'\]/);
  const css = fs.readFileSync(new URL('../src/ui/tokens.css', import.meta.url), 'utf8');
  assert.match(css, /prefers-color-scheme: dark\)[^{]*\{\s*:root:not\(\[data-theme="light"\]\)/); // 沒設 data-theme 時跟隨系統
  assert.match(css, /:root\[data-theme="dark"\]/);
});

test('四個語系都有外觀的字串', () => {
  for (const code of ['zh-TW', 'en', 'ja', 'ko']) for (const k of ['theme.label', ...THEMES.map((x) => `theme.${x.value}`)]) assert.ok(DICTS[code][k], `${code} ${k}`);
});
