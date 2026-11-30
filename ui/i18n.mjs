// 介面多語系（零依賴；瀏覽器與測試共用）。字串以 key 取用，語系檔在 ./i18n/<code>.mjs，術語見 ./i18n/GLOSSARY.md。
// 預設 zh-TW（沿用既有行為，測試也以它為準）；缺 key 時退回 zh-TW，再退回 key 本身（測試會擋住缺 key）。
import zhTW from './i18n/zh-TW.mjs';
import en from './i18n/en.mjs';
import ja from './i18n/ja.mjs';
import ko from './i18n/ko.mjs';

/** 支援的語言：code 為語系檔名與 localStorage 值，html 為 <html lang>，label 一律用該語言自己的名稱。 */
export const LANGS = [
  { code: 'zh-TW', html: 'zh-Hant-TW', label: '繁體中文' },
  { code: 'en', html: 'en', label: 'English' },
  { code: 'ja', html: 'ja', label: '日本語' },
  { code: 'ko', html: 'ko', label: '한국어' },
];
export const DICTS = { 'zh-TW': zhTW, en, ja, ko };
export const FALLBACK = 'en';
let lang = 'zh-TW';

/** 瀏覽器語言清單 → 支援的語言；任何中文（含簡體）歸 zh-TW，都不認得時用 en。 */
export function detectLang(list = []) {
  for (const raw of list) {
    const l = String(raw).toLowerCase();
    if (l.startsWith('zh')) return 'zh-TW';
    if (l.startsWith('ja')) return 'ja';
    if (l.startsWith('ko')) return 'ko';
    if (l.startsWith('en')) return 'en';
  }
  return FALLBACK;
}
export const isLang = (c) => LANGS.some((x) => x.code === c);
/** 切換語言；不認得的值忽略。回傳目前語言。 */
export function setLang(c) { if (isLang(c)) lang = c; return lang; }
export const getLang = () => lang;
/** Intl 用的語系代碼。 */
export const locale = () => lang;
/** 數字依語系格式化（計數用；port、版本號等識別值不要經過它）。 */
export const num = (n) => new Intl.NumberFormat(lang).format(n);
export const has = (key) => key in DICTS[lang] || key in DICTS['zh-TW'];

/**
 * 取字串並代入 {name} 參數。params.n 為數字時，若有 `key.one` 且該語言的複數規則為 one 就用單數形（英文）。
 * @param {string} key 語系檔的 key @param {Record<string, string|number>} [params]
 */
export function t(key, params) {
  const d = DICTS[lang];
  let s = d[key];
  if (typeof params?.n === 'number' && `${key}.one` in d && new Intl.PluralRules(lang).select(params.n) === 'one') s = d[`${key}.one`];
  s ??= DICTS['zh-TW'][key] ?? key;
  return params ? s.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m)) : s;
}
