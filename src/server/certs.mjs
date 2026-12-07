// 憑證管理：Let's Encrypt（acme-client，DNS-01）。Cloudflare 供應商在此；其他供應商見 dnsproviders.mjs。
// Token 只在記憶體中使用：不記錄、不顯示、不寫入其他檔案。ACME 與 Cloudflare 呼叫皆可注入 mock。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { X509Certificate } from 'node:crypto';
import { plat } from '../shared/platform.mjs';
import { tokenGuide } from './tokenguide.mjs';

export const DIRECTORY = {
  production: 'https://acme-v02.api.letsencrypt.org/directory',
  staging: 'https://acme-staging-v02.api.letsencrypt.org/directory',
};
export const RENEW_BEFORE_DAYS = 30;
const CF_API = 'https://api.cloudflare.com/client/v4';
const DAY_MS = 86_400_000;

/** 憑證是否需要（續）申請：無法判讀到期日，或距到期不超過 days 天。 */
export function needsRenewal(notAfter, now = new Date(), days = RENEW_BEFORE_DAYS) {
  return !(notAfter instanceof Date) || Number.isNaN(notAfter.getTime()) || notAfter.getTime() - now.getTime() <= days * DAY_MS;
}

/** 從 PEM 讀到期日。 */
export const certExpiry = (pem) => new Date(new X509Certificate(pem).validTo);

/** 解析 KEY=VALUE 格式的 env 檔，取指定 key（支援引號與 export 前綴）；找不到回傳 null。 */
export function parseEnvFile(text, key) {
  for (const raw of text.split('\n')) {
    const m = raw.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && m[1] === key) return m[2].replace(/^(['"])(.*)\1$/, '$2') || null;
  }
  return null;
}

/** Cloudflare token：環境變數優先，其次 cf.env。找不到丟錯（訊息不含任何 token 內容）。 */
export function loadCloudflareToken({ env = process.env, file, host, readFile = (f) => fs.readFileSync(f, 'utf8') } = {}) {
  if (env.CLOUDFLARE_API_TOKEN) return env.CLOUDFLARE_API_TOKEN;
  let text = '';
  try { text = readFile(file); } catch (e) { if (e.code !== 'ENOENT') throw new Error(`無法讀取 ${file}：${e.code || e.message}`); }
  const t = parseEnvFile(text, 'CLOUDFLARE_API_TOKEN');
  if (!t) throw new Error(`找不到 CLOUDFLARE_API_TOKEN（環境變數或 ${file}）。${tokenGuide({ provider: 'cloudflare', host, env })}`);
  return t;
}

/** Cloudflare API 呼叫器。錯誤只帶 Cloudflare 回傳的訊息，絕不帶 Authorization。 */
const cfCaller = (token, f, hint = '') => async (p, init = {}) => {
  const r = await f(CF_API + p, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15_000) });
  const j = await r.json();
  if (!j.success) throw new Error(`Cloudflare API 失敗（HTTP ${r.status}）：${(j.errors || []).map((e) => e.message).join('；') || '未知錯誤'}${hint && [401, 403].includes(r.status) ? `。${hint}` : ''}`);
  return j.result;
};

/** 由完整網域逐層往上找 zone（sub.example.com → example.com），回傳 zone 物件。 */
async function findZoneObj(call, domain) {
  const parts = domain.split('.');
  for (let i = 0; i < parts.length - 1; i++) {
    const zones = await call(`/zones?name=${encodeURIComponent(parts.slice(i).join('.'))}`);
    if (zones[0]) return zones[0];
  }
  throw new Error(`Cloudflare 找不到 ${domain} 所屬的 zone（token 權限或範圍不足？）`);
}

/** Cloudflare DNS：建立／刪除 TXT 紀錄（fetch 可注入）。 */
export function cloudflareDns({ token, fetch: f = fetch, hint }) {
  const call = cfCaller(token, f, hint);
  const findZone = async (domain) => (await findZoneObj(call, domain)).id;
  return {
    async setTxt(name, content) {
      const zone = await findZone(name);
      const rec = await call(`/zones/${zone}/dns_records`, { method: 'POST', body: JSON.stringify({ type: 'TXT', name, content, ttl: 60 }) });
      return { zone, id: rec.id };
    },
    async removeTxt({ zone, id }) { await call(`/zones/${zone}/dns_records/${id}`, { method: 'DELETE' }); },
  };
}

/**
 * 唯讀驗證 Cloudflare：找得到 zone、能讀 DNS 紀錄。不建立任何紀錄。
 * canEdit：zone 回傳的 permissions 含 dns_records:edit 才為 true；沒有 permissions 欄位時為 null（無法唯讀確認）。
 * @returns {Promise<{zone:string, canEdit:boolean|null}>}
 */
export async function cloudflareProbe({ token, host, fetch: f = fetch, hint }) {
  const call = cfCaller(token, f, hint);
  const zone = await findZoneObj(call, host);
  await call(`/zones/${zone.id}/dns_records?type=TXT&per_page=1`);
  return { zone: zone.name, canEdit: Array.isArray(zone.permissions) ? zone.permissions.some((p) => /dns_records:edit/.test(p)) : null };
}

/** 確保目錄存在且權限為 700（含 ~/.config/devhub）。 */
export function ensurePrivateDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  plat.chmod(dir, 0o700);
  // 一併收緊上層的 certs／devhub 目錄
  for (let p = path.dirname(dir), i = 0; i < 2 && ['certs', 'devhub'].includes(path.basename(p)); p = path.dirname(p), i++) plat.chmod(p, 0o700);
}
export const writeSecret = (file, data) => { fs.writeFileSync(file, data, { mode: 0o600 }); plat.chmod(file, 0o600); };

/**
 * 向 Let's Encrypt 申請憑證（DNS-01）。acme 與 dns 可注入；propagateMs 為建立 TXT 後的等待。
 * @returns {Promise<{key:string, cert:string}>}
 */
export async function issueWithAcme({ host, dir, directoryUrl, dns, acme, propagateMs = dns?.propagateMs ?? 5000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  acme ??= (await import('acme-client')).default;
  const accountFile = path.join(dir, 'account.key');
  let accountKey;
  try { accountKey = fs.readFileSync(accountFile); } catch (e) { if (e.code !== 'ENOENT') throw e; accountKey = await acme.crypto.createPrivateKey(); writeSecret(accountFile, accountKey); }
  const client = new acme.Client({ directoryUrl, accountKey });
  const [key, csr] = await acme.crypto.createCsr({ commonName: host });
  const handles = new Map();
  const cert = await client.auto({
    csr, termsOfServiceAgreed: true, challengePriority: ['dns-01'],
    challengeCreateFn: async (authz, _challenge, keyAuthorization) => {
      handles.set(authz.identifier.value, await dns.setTxt(`_acme-challenge.${authz.identifier.value}`, keyAuthorization));
      await sleep(propagateMs);
    },
    challengeRemoveFn: async (authz) => {
      const h = handles.get(authz.identifier.value);
      if (h) { handles.delete(authz.identifier.value); await dns.removeTxt(h); }
    },
  });
  return { key: key.toString(), cert };
}

/**
 * 啟動／續期用：憑證存在且距到期超過 30 天就沿用，否則（或 force）呼叫 issue 申請新的並寫檔。
 * isValid：額外的沿用條件（例如本機 CA 重建後，舊憑證不再由現行 CA 簽發就必須重簽）。
 * @param {{dir:string, host:string, now?:Date, force?:boolean, issue:()=>Promise<{key:string,cert:string}>, parseExpiry?:(pem:string)=>Date, isValid?:(cert:string)=>boolean}} o
 * @returns {Promise<{key:string, cert:string, notAfter:Date, renewed:boolean}>}
 */
export async function ensureCert({ dir, host, now = new Date(), force = false, issue, parseExpiry = certExpiry, isValid = () => true }) {
  ensurePrivateDir(dir);
  const keyFile = path.join(dir, `${host}.key`), certFile = path.join(dir, `${host}.crt`);
  if (!force) {
    try {
      const key = fs.readFileSync(keyFile, 'utf8'), cert = fs.readFileSync(certFile, 'utf8');
      const notAfter = parseExpiry(cert);
      if (!needsRenewal(notAfter, now) && isValid(cert)) return { key, cert, notAfter, renewed: false };
    } catch (e) { if (e.code !== 'ENOENT' && !(e instanceof TypeError) && e.code !== 'ERR_OSSL_PEM_NO_START_LINE') throw e; }
  }
  const { key, cert } = await issue();
  const notAfter = parseExpiry(cert);
  // 先寫憑證再寫金鑰失敗時，下次啟動會因解析失敗而重新申請，不會用到不成對的檔案
  writeSecret(keyFile, key);
  fs.writeFileSync(certFile, cert, { mode: 0o644 });
  return { key, cert, notAfter, renewed: true };
}

/**
 * 額外網域（proxy.domains）的憑證：每個網域一張，放在 root/<網域>/，依序申請／沿用。
 * 一個網域失敗只記在它自己的結果，不中斷其他網域（例如 DNS token 沒有該 zone 的權限）。
 * @param {{root:string, domains:string[], now?:Date, force?:boolean, issue:(host:string)=>Promise<{key:string,cert:string}>, parseExpiry?:(pem:string)=>Date}} o
 * @returns {Promise<Array<{host:string, key?:string, cert?:string, notAfter?:Date, renewed?:boolean, error?:string}>>}
 */
export async function ensureDomainCerts({ root, domains, now, force = false, issue, parseExpiry }) {
  const out = [];
  for (const host of domains) {
    try { out.push({ host, ...(await ensureCert({ dir: path.join(root, host), host, now, force, issue: () => issue(host), parseExpiry })) }); }
    catch (e) { out.push({ host, error: e.message }); }
  }
  return out;
}

/** 所有 listener 共用的 SNI：getCtx 依 servername（小寫）回傳額外網域的 SecureContext；沒有就用伺服器的主憑證。 */
export const sniCallback = (getCtx) => (servername, cb) => cb(null, getCtx(String(servername || '').toLowerCase()) || null);

/** 憑證根目錄：設定目錄下的 certs（POSIX ~/.config/devhub/certs、Windows %APPDATA%\devhub\certs），staging 與 local-ca 另放子目錄避免混用。 */
export const certDir = (acmeEnv, root = plat.isWin ? plat.path.join(plat.configDir(), 'certs') : path.join(os.homedir(), '.config/devhub/certs'), mode = 'letsencrypt') => (mode === 'local-ca' ? path.join(root, 'local-ca') : acmeEnv === 'staging' ? path.join(root, 'staging') : root);
