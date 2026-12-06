// DNS-01 供應商：依設定 tls.dnsProvider 選擇。供應商只需要兩個動作：setTxt(name, content) 與 removeTxt(handle)。
// Token 只在記憶體中使用；任何會輸出的字串（網址、錯誤）都先遮蔽 token。
import fs from 'node:fs';
import dnsPromises from 'node:dns/promises';
import { tokenGuide } from './tokenguide.mjs';
import { cloudflareDns, loadCloudflareToken, parseEnvFile } from './certs.mjs';

export const PROVIDERS = ['cloudflare', 'duckdns'];
export const DUCKDNS_UPDATE = 'https://www.duckdns.org/update';
const DUCKDNS_SUFFIX = '.duckdns.org';
// 公開解析器（UDP 備援；主要走 DoH）：DuckDNS 的 TXT 更新後，等這些解析器查得到才通知 ACME 驗證
const PUBLIC_RESOLVERS = ['1.1.1.1', '8.8.8.8'];
const DEFAULT_DOH = ['https://cloudflare-dns.com/dns-query', 'https://dns.google/resolve'];

/** 設定的供應商名稱；未設定視為 cloudflare（相容舊設定）。 */
export function providerName(tls = {}, env = process.env) {
  const name = env.DEVHUB_DNS_PROVIDER || tls.dnsProvider || 'cloudflare';
  if (!PROVIDERS.includes(name)) throw new Error(`不支援的 tls.dnsProvider：${name}（支援：${PROVIDERS.join('、')}）`);
  return name;
}

/** 由主機名稱推出 DuckDNS 子網域：必須是 <name>.duckdns.org（單層）。 */
export function duckdnsSub(host) {
  const h = String(host || '').toLowerCase();
  const sub = h.endsWith(DUCKDNS_SUFFIX) ? h.slice(0, -DUCKDNS_SUFFIX.length) : '';
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(sub)) throw new Error(`tls.dnsProvider 為 duckdns 時，proxy.host 必須是 <name>${DUCKDNS_SUFFIX}（目前：${host || '未設定'}）`);
  return sub;
}

/** 啟動前驗證：供應商名稱合法，且 duckdns 的主機名稱與每個額外網域（proxy.domains）都是 <name>.duckdns.org。失敗丟錯並說明原因。 */
export function validateTls(tls, host, env = process.env, domains = []) {
  if (providerName(tls, env) !== 'duckdns') return;
  duckdnsSub(host);
  for (const d of domains) { try { duckdnsSub(d); } catch { throw new Error(`tls.dnsProvider 為 duckdns 時，proxy.domains 的每個網域都必須是 <name>${DUCKDNS_SUFFIX}（目前：${d}）`); } }
}

/** 把字串中的 token 換成 ***（含 URL 編碼後的形式）。 */
export const maskSecret = (text, token) => (token ? String(text).split(token).join('***').split(encodeURIComponent(token)).join('***') : String(text));

/** DuckDNS token：環境變數 DUCKDNS_TOKEN 優先，其次 env 檔。找不到丟錯（訊息不含 token）。 */
export function loadDuckdnsToken({ env = process.env, file, host, readFile = (f) => fs.readFileSync(f, 'utf8') } = {}) {
  if (env.DUCKDNS_TOKEN) return env.DUCKDNS_TOKEN;
  let text = '';
  try { text = readFile(file); } catch (e) { if (e.code !== 'ENOENT') throw new Error(`無法讀取 ${file}：${e.code || e.message}`); }
  const t = parseEnvFile(text, 'DUCKDNS_TOKEN');
  if (!t) throw new Error(`找不到 DUCKDNS_TOKEN（環境變數或 ${file}）。${tokenGuide({ provider: 'duckdns', host, env })}`);
  return t;
}

/** DoH 回應（application/dns-json）取 TXT 值：Answer 中 type 16 的 data，去掉引號並串接多段。 */
export function parseDohTxt(json) {
  return (json?.Answer || []).filter((a) => a.type === 16 && typeof a.data === 'string').map((a) => {
    const parts = [...a.data.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\(.)/g, '$1'));
    return parts.length ? parts.join('') : a.data;
  });
}

/** DNS-over-HTTPS 查 TXT：走 fetch，因此會經過全域 proxy。 */
export async function resolveTxtDoh(name, url, f = fetch) {
  const r = await f(`${url}${url.includes('?') ? '&' : '?'}${new URLSearchParams({ name, type: 'TXT' })}`, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`DoH HTTP ${r.status}`);
  return parseDohTxt(await r.json());
}

/** UDP 查 TXT（指定公開解析器，不吃本機快取）。 */
export async function resolveTxtUdp(name, servers) {
  const r = new dnsPromises.Resolver({ timeout: 3000, tries: 1 });
  r.setServers(servers);
  try { return (await r.resolveTxt(name)).map((c) => c.join('')); }
  catch (e) { if (['ENOTFOUND', 'ENODATA'].includes(e.code)) return []; throw e; }
}

/** DoH 回應取 A 紀錄：Answer 中 type 1 的 data；Status 3 為 NXDOMAIN。 */
export function parseDohA(json) {
  return { addrs: (json?.Answer || []).filter((a) => a.type === 1 && typeof a.data === 'string').map((a) => a.data), nxdomain: json?.Status === 3 };
}

/**
 * 以公開 DoH 查 A 紀錄（不經本機解析器，所以看得到「公開 DNS 的真實內容」，不受本機 DNS rebinding 防護影響）。
 * 任一 DoH 查得到就算數；全部失敗才丟錯（呼叫端視為「無法判斷」）。
 * @param {{doh?:string[]}} [resolvers] 同 tls.txtResolvers
 * @returns {Promise<{addrs:string[], nxdomain:boolean}>}
 */
export async function resolveAPublic(name, resolvers = {}, { fetch: f = fetch } = {}) {
  const query = async (url) => {
    const r = await f(`${url}${url.includes('?') ? '&' : '?'}${new URLSearchParams({ name, type: 'A' })}`, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`DoH HTTP ${r.status}`);
    return parseDohA(await r.json());
  };
  const res = await Promise.allSettled((resolvers.doh ?? DEFAULT_DOH).map(query));
  const ok = res.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  if (!ok.length) throw new Error(res.map((r) => r.reason?.code || r.reason?.message).join('；') || '沒有可用的 DoH 解析器');
  const addrs = [...new Set(ok.flatMap((v) => v.addrs))];
  return { addrs, nxdomain: !addrs.length && ok.every((v) => v.nxdomain) };
}

/**
 * 同時用 DoH 與 UDP 查 TXT，取聯集（任一方式看到值即可）；全部失敗才丟錯。
 * 公司網路常擋 UDP 53 且不經 HTTP proxy，DoH 走 fetch 會用全域 proxy。
 * @param {{doh?:string[], udp?:string[]}} [resolvers] 可由設定 tls.txtResolvers 覆寫；空陣列代表停用該方式
 */
export async function resolveTxtPublic(name, resolvers = {}, { fetch: f = fetch, udp = resolveTxtUdp, doh = resolveTxtDoh } = {}) {
  const dohUrls = resolvers.doh ?? DEFAULT_DOH, udpServers = resolvers.udp ?? PUBLIC_RESOLVERS;
  const jobs = [...dohUrls.map((u) => doh(name, u, f)), ...(udpServers.length ? [udp(name, udpServers)] : [])];
  const res = await Promise.allSettled(jobs);
  const ok = res.filter((r) => r.status === 'fulfilled');
  if (!ok.length) throw new Error(res.map((r) => r.reason?.code || r.reason?.message).join('；') || '沒有可用的解析器');
  return [...new Set(ok.flatMap((r) => r.value))];
}

/**
 * DuckDNS DNS：以 update API 設定／清除 TXT。DuckDNS 一個網域只有一筆 TXT，
 * 設定後輪詢公開 DNS，查得到才返回（逾時丟錯）。fetch、resolveTxt、sleep 皆可注入。
 * @param {{host:string, token:string, setIp?:boolean, fetch?:Function, resolveTxt?:Function, sleep?:Function, log?:Function, pollMs?:number, maxAttempts?:number}} o
 */
export function duckdnsDns({ host, token, setIp = false, hint = '', fetch: f = fetch, resolveTxt = (n) => resolveTxtPublic(n), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = () => {}, pollMs = 5000, maxAttempts = 36 }) {
  const sub = duckdnsSub(host);
  /** 組網址（含 token，只用於請求；輸出一律經 maskUrl）。 */
  const url = (params) => `${DUCKDNS_UPDATE}?${new URLSearchParams({ domains: sub, token, ...params, verbose: 'true' })}`;
  const maskUrl = (u) => maskSecret(u, token);
  const call = async (params, what) => {
    const u = url(params);
    log(`DuckDNS ${what}：${maskUrl(u)}`);
    let body;
    try {
      const r = await f(u, { signal: AbortSignal.timeout(15_000) });
      body = (await r.text()).trim();
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    } catch (e) { throw new Error(`DuckDNS ${what}失敗：${maskSecret(e.cause?.code || e.message, token)}`); }
    if (!body.startsWith('OK')) throw new Error(`DuckDNS ${what}被拒絕（回應 ${maskSecret(body.split('\n')[0], token) || '空白'}）：請檢查 token 與子網域 ${sub} 是否屬於同一個帳號${hint ? `。${hint}` : ''}`);
  };
  // 失敗時明說 devhub 沒能更新，以及使用者要自己做的事
  const setA = () => call({ ip: '127.0.0.1' }, '設定 A 紀錄').catch((e) => { throw Object.assign(new Error(`devhub 沒能更新你的 DuckDNS A 紀錄：${e.message}。請自己到 https://www.duckdns.org 把 ${host} 的 IP 設為 127.0.0.1`), { reason: e.message }); });
  return {
    propagateMs: 0, // 傳播由 setTxt 內輪詢處理
    async setTxt(name, content) {
      if (setIp) await setA();
      else log(`DuckDNS：已關閉自動設定 A 紀錄，devhub 不會更新你的 DNS 記錄。請確認 ${host} 的 A 紀錄是 127.0.0.1（到 https://www.duckdns.org 設定）`);
      await call({ txt: content }, '設定 TXT');
      for (let i = 1; i <= maxAttempts; i++) {
        let seen = [];
        try { seen = await resolveTxt(name); } catch (e) { log(`DuckDNS 查詢 TXT 失敗（第 ${i} 次）：${e.code || e.message}`); }
        if (seen.includes(content)) { log(`DuckDNS TXT 已傳播（第 ${i} 次查詢）`); return { name }; }
        if (i < maxAttempts) await sleep(pollMs);
      }
      throw new Error(`DuckDNS TXT 傳播逾時：${maxAttempts} 次查詢（約 ${Math.round(maxAttempts * pollMs / 1000)} 秒）仍查不到 ${name}；請確認本機能連到公開 DNS（DoH 或 UDP 53 的公開解析器）`);
    },
    /** 把 A 紀錄設為 127.0.0.1。 */
    setIp: setA,
    async removeTxt() { await call({ clear: 'true' }, '清除 TXT'); },
  };
}

/**
 * 依設定建立供應商。檔案路徑由呼叫端提供（已展開 ~）。
 * @param {{tls?:object, host:string, files:{cloudflare:string, duckdns:string}, env?:object, log?:Function}} o
 */
export function createDnsProvider({ tls = {}, host, files, env = process.env, log }) {
  if (providerName(tls, env) === 'duckdns') return duckdnsDns({ host, token: loadDuckdnsToken({ env, file: files.duckdns, host }), hint: tokenGuide({ provider: 'duckdns', host, env }), setIp: tls.duckdnsSetIp !== false, resolveTxt: (n) => resolveTxtPublic(n, tls.txtResolvers), log });
  log?.(`Cloudflare：devhub 只建立與清除驗證用的 TXT 紀錄，不會更新你的 DNS 記錄。請自己確認 ${host} 的 A 紀錄是 127.0.0.1（Cloudflare 的 DNS → Records，Proxy status 選 DNS only）`);
  return cloudflareDns({ token: loadCloudflareToken({ env, file: files.cloudflare, host }), hint: tokenGuide({ provider: 'cloudflare', host, env }) });
}
