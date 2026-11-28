// 管理 API 的選用 token（server.requireToken，預設關閉＝行為與過去完全相同）與 server.adminViaProxy。
// token 是 32 位元組隨機值（64 個十六進位字元），存在設定目錄的 admin.token（0600）；CLI／MCP 讀檔帶 X-Devhub-Token，
// 網頁第一次以 ?token= 開啟後換成 HttpOnly、SameSite=Strict 的 cookie。這裡只放純邏輯與檔案存取，HTTP 流程在 devhub.mjs。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { configPath } from './config.mjs';
import { plat } from './platform.mjs';

export const TOKEN_HEADER = 'x-devhub-token';
export const COOKIE_NAME = 'devhub_token';
const TOKEN_RE = /^[0-9a-f]{64}$/;

/** 是否啟用 token：只有 server.requireToken === true 才算。 */
export const requireTokenOf = (raw) => raw?.server?.requireToken === true;
/** 代理網域的 /devhub/ 管理入口是否開放：只有 server.adminViaProxy === false 才關閉（預設開）。 */
export const adminViaProxyOf = (raw) => raw?.server?.adminViaProxy !== false;
/** 回傳設定了 server.<key> 的新設定物件（其餘欄位不動）。 */
export const withServerSetting = (raw, key, value) => ({ ...raw, server: { ...(raw?.server && typeof raw.server === 'object' ? raw.server : {}), [key]: value } });

/** token 檔路徑：DEVHUB_TOKEN_FILE 優先，否則設定檔旁的 admin.token（CLI 與伺服器用同一套規則，所以自動找得到）。 */
export const tokenFile = (env = process.env) => (env.DEVHUB_TOKEN_FILE ? path.resolve(env.DEVHUB_TOKEN_FILE) : path.join(path.dirname(configPath(env)), 'admin.token'));

/** 讀 token；檔案不存在、格式不符回傳 null（不丟錯：CLI 在沒啟用 token 時本來就沒有檔案）。 */
export function readToken(file) {
  try { const t = fs.readFileSync(file, 'utf8').trim(); return TOKEN_RE.test(t) ? t : null; }
  catch (e) { if (e.code === 'ENOENT') return null; throw new Error(`無法讀取 token 檔 ${file}：${e.code || e.message}`); }
}

/**
 * CLI／MCP／server 指令對本機管理 API 的請求標頭：有 token 檔就帶 X-Devhub-Token（沒啟用 token 時沒有檔案，什麼都不帶，伺服器也不看）。
 * 只在連 127.0.0.1／localhost 的呼叫端使用（CLI 本來就拒絕其他位址）。
 */
export const tokenHeader = (env = process.env) => { const t = readToken(tokenFile(env)); return t ? { 'X-Devhub-Token': t } : {}; };

/** 產生新 token 並寫入（0600，目錄 0700）；舊 token 立即失效。 */
export function generateToken(file) {
  const token = crypto.randomBytes(32).toString('hex');
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, `${token}\n`, { mode: 0o600 });
  plat.chmod(file, 0o600); // 檔案已存在時 writeFileSync 不會改權限
  return token;
}

/** 讀 token，沒有（或格式壞掉）就產生。 */
export const ensureToken = (file) => readToken(file) ?? generateToken(file);

/** 常數時間比對；長度不同直接 false。 */
export function sameToken(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** 從 Cookie 標頭取指定名稱的值；沒有回傳 undefined。 */
export function cookieValue(header, name = COOKIE_NAME) {
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

/**
 * 請求是否帶了正確的 token（標頭 X-Devhub-Token 或 cookie）。
 * @returns {'header'|'cookie'|null} 通過的方式；沒帶或不符回傳 null
 */
export function tokenAuth(headers, token) {
  if (sameToken(headers[TOKEN_HEADER], token)) return 'header';
  if (sameToken(cookieValue(headers.cookie), token)) return 'cookie';
  return null;
}

/** Set-Cookie 值：HttpOnly、SameSite=Strict；經代理（https）加 Secure 並把路徑限在 /devhub，避免同網域的其他 dev 服務收到。 */
export const authCookie = (token, { viaProxy }) => `${COOKIE_NAME}=${token}; HttpOnly; SameSite=Strict; Path=${viaProxy ? '/devhub' : '/'}; Max-Age=31536000${viaProxy ? '; Secure' : ''}`;

/** 沒帶 token 時的說明（API 的 error 與頁面共用）：怎麼取得 token、怎麼開網頁。 */
export const tokenHelp = (file, port) => `管理 API 已啟用 token（server.requireToken）。CLI／MCP 會自動讀取 ${file}；其他呼叫請帶標頭 X-Devhub-Token（內容是該檔）。網頁請先在終端機執行 devhub server token url 取得登入網址（${`http://127.0.0.1:${port}/?token=…`}）。`;

/** 把 URL 的 token 查詢參數拿掉，回傳「path?其餘 query」。 */
export function stripTokenParam(url) {
  const u = new URL(url, 'http://x');
  u.searchParams.delete('token');
  return u.pathname + u.search;
}
