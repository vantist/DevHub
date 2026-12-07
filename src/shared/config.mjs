// 使用者設定的位置與首次建立。設定放在 repo 外（POSIX 預設 ~/.config/devhub/services.json，Windows 為 %APPDATA%\devhub\services.json），repo 只提供範例。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { plat } from './platform.mjs';

/** 展開開頭的 ~。 */
export const expandHome = (p, home = os.homedir()) => plat.expandHome(p, home);

/** 使用者設定檔路徑：環境變數 DEVHUB_CONFIG 優先，否則設定目錄（POSIX ~/.config/devhub、Windows %APPDATA%\devhub）下的 services.json。 */
export function configPath(env = process.env, home = os.homedir(), p = plat) {
  return env.DEVHUB_CONFIG ? path.resolve(expandHome(env.DEVHUB_CONFIG, home)) : p.isWin ? p.path.join(p.configDir(), 'services.json') : p.path.join(home, '.config/devhub/services.json');
}

/**
 * 設定檔不存在時，從範例複製一份（目錄 700、檔案 600，因為 env 可能放敏感值）；已存在則不動。
 * @returns {{created:boolean}}
 */
export function ensureConfig({ file, example, p = plat }) {
  if (fs.existsSync(file)) return { created: false };
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  p.chmod(dir, 0o700); // Windows 上 mode 無效，改以 icacls 限制
  if (p.isWin) {
    // 範例的 ~/.config/devhub/… 是 POSIX 慣例；Windows 的 token 檔預設在 %APPDATA%\devhub，憑證目錄與 env 檔不寫死，改用平台預設，位置才一致
    const ex = JSON.parse(fs.readFileSync(example, 'utf8'));
    if (ex.proxy) { delete ex.proxy.cfEnvFile; delete ex.proxy.certDir; }
    fs.writeFileSync(file, `${JSON.stringify(ex, null, 2)}\n`, { flag: 'wx' });
  } else fs.copyFileSync(example, file, fs.constants.COPYFILE_EXCL); // 競態時不覆蓋別人剛建好的檔
  p.chmod(file, 0o600);
  return { created: true };
}

/** 主機名稱：小寫、至少兩段，最後一段不可全為數字（排除 IP）。 */
const DOMAIN_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+(?=[a-z0-9-]*[a-z])[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * 驗證並標準化 proxy.domains（額外網域，各自持有憑證、只服務明確宣告該 host 的服務）。
 * proxy.host 本身與它的子網域已由主憑證涵蓋、也由服務 host 簡寫使用，列進來會讓主網域被當成隔離網域，所以拒絕。
 * @param {unknown} domains 設定值；undefined／null 視為 []
 * @param {string} host proxy.host
 * @returns {string[]} 去頭尾空白、轉小寫後的清單
 */
export function validateDomains(domains, host) {
  if (domains === undefined || domains === null) return [];
  if (!Array.isArray(domains)) throw new Error('proxy.domains 必須是網域清單');
  const base = String(host || '').trim().toLowerCase();
  const out = [];
  domains.forEach((d, i) => {
    const v = typeof d === 'string' ? d.trim().toLowerCase() : '';
    const at = `proxy.domains[${i}]（${typeof d === 'string' ? d : JSON.stringify(d)}）`;
    if (!DOMAIN_RE.test(v)) throw new Error(`${at} 不是有效的網域名稱`);
    if (base && v === base) throw new Error(`${at} 就是 proxy.host，不需要另外列出`);
    if (base && v.endsWith(`.${base}`)) throw new Error(`${at} 是 proxy.host 的子網域，已由主憑證涵蓋；請改用服務的 host`);
    if (out.includes(v)) throw new Error(`${at} 重複`);
    out.push(v);
  });
  return out;
}

export const SECRET_KEY_RE = /token|secret|passw(or)?d|api[-_]?key|credential|private[-_]?key|auth|dsn|jwt|cookie|bearer|salt|signing|connection[-_]?string/i;

/** 值裡網址的帳密（`scheme://user:密碼@host`）遮成 `user:***`：DATABASE_URL、git remote 這類名稱看不出是秘密的值也不外洩。 */
export const maskUrlCreds = (v) => (typeof v === 'string' ? v.replace(/(\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@]*):[^/\s@]+@/gi, '$1:***@') : v);

/** 一個變數／欄位的顯示值：名稱像秘密整個遮掉，否則只遮網址內的帳密。空值原樣。 */
export const maskValue = (key, v) => (SECRET_KEY_RE.test(key) && typeof v === 'string' && v ? '***' : maskUrlCreds(v));

/**
 * 匯出用：遞迴把名稱像秘密（token、secret、password、api key、credential、private key、auth、dsn、jwt、cookie…）的欄位值換成 `***`、其餘字串值內網址的帳密遮成 `user:***`，
 * 包含服務 env 的各個變數。只改複本，不動原物件；結構與其他欄位原樣保留。
 * @param {any} v 設定檔內容
 */
export function redactConfig(v) {
  if (Array.isArray(v)) return v.map(redactConfig);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'string' ? maskValue(k, x) : redactConfig(x)]));
}
