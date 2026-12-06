// 介面上的代理與憑證設定：驗證輸入、寫入 token（只寫不讀）、唯讀測試連線、套用與回滾。
// 對外 I/O（申請憑證、寫設定檔）一律由呼叫端注入，方便以 mock 測試。Token 絕不進回傳值、錯誤訊息或 log。
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import dnsPromises from 'node:dns/promises';
import { expandHome, validateDomains } from '../shared/config.mjs';
import { buildTable } from './proxy.mjs';
import { plat } from '../shared/platform.mjs';
import { parseEnvFile, cloudflareProbe, loadCloudflareToken, ensurePrivateDir } from './certs.mjs';
import { tlsMode, MODES, caInfo, loadCustomCert } from './localca.mjs';
import { tokenGuide } from './tokenguide.mjs';
import { queryLocalA } from './dnswire.mjs';
import { PROVIDERS, providerName, validateTls, duckdnsDns, loadDuckdnsToken, maskSecret, resolveAPublic } from './dnsproviders.mjs';

/** 驗證失敗或不允許的操作；status 對應 HTTP 狀態，extra 併入回應。 */
export class PanelError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}

const TOKEN_KEY = { cloudflare: 'CLOUDFLARE_API_TOKEN', duckdns: 'DUCKDNS_TOKEN' };
const TOKEN_ENV = TOKEN_KEY; // 同名環境變數會優先於檔案
const HOST_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
// 可由環境變數鎖定的欄位：被鎖定時面板改它不會生效，所以直接拒絕
const ENV_LOCK = { cfEnvFile: 'DEVHUB_CF_ENV', duckdnsEnvFile: 'DEVHUB_DUCKDNS_ENV', certDir: 'DEVHUB_CERT_ROOT', dnsProvider: 'DEVHUB_DNS_PROVIDER' };

/** 把使用者設定（含預設值與環境變數覆寫）解析成執行期設定；啟動與套用共用。 */
export function resolveRuntime(cfg, env = process.env, home = os.homedir()) {
  const proxy = cfg.proxy || {}, tls = cfg.tls || {};
  return {
    host: proxy.host || '',
    domains: buildTable(cfg).domains, // proxy.domains 額外網域（各自持有憑證）
    tls,
    cfEnvFile: expandHome(env.DEVHUB_CF_ENV || proxy.cfEnvFile || plat.userPath('cf.env'), home),
    duckdnsEnvFile: expandHome(env.DEVHUB_DUCKDNS_ENV || tls.duckdnsEnvFile || plat.userPath('duckdns.env'), home),
    certRoot: expandHome(env.DEVHUB_CERT_ROOT || proxy.certDir || plat.userPath('certs'), home),
    mode: tlsMode(tls),
    certFile: tls.certFile ? expandHome(tls.certFile, home) : '', keyFile: tls.keyFile ? expandHome(tls.keyFile, home) : '',
    caDir: expandHome(env.DEVHUB_CA_DIR || plat.userPath('ca'), home), // 根 CA 目錄；只有環境變數可覆寫（測試用）
  };
}

/**
 * 路徑欄位：只接受家目錄底下的路徑，拒絕 `..`、相對路徑與家目錄本身。回傳展開後的絕對路徑。
 * @param {string} p 原始輸入（可用 ~/ 開頭）
 */
export function checkHomePath(p, home = os.homedir()) {
  if (typeof p !== 'string' || !p.trim()) throw new PanelError(400, '路徑不可空白');
  const raw = p.trim();
  if (raw.includes('\0')) throw new PanelError(400, '路徑含不合法字元');
  if (raw.split(/[\\/]+/).includes('..')) throw new PanelError(400, `路徑不可含 ..：${raw}`);
  const abs = expandHome(raw, home);
  if (!plat.path.isAbsolute(abs)) throw new PanelError(400, `路徑必須是絕對路徑或以 ~/ 開頭：${raw}`);
  const norm = plat.path.normalize(abs);
  if (!plat.isUnder(norm, home)) throw new PanelError(400, `路徑必須在家目錄（${home}）底下：${raw}`);
  return norm;
}

/** env 檔另外要求：所在目錄不能是家目錄本身（目錄會被設為 700）。 */
export function checkEnvFilePath(p, home = os.homedir()) {
  const abs = checkHomePath(p, home);
  if (plat.samePath(plat.path.dirname(abs), home)) throw new PanelError(400, `env 檔不可直接放在家目錄（所在目錄會被設為 700），請放進子目錄：${p}`);
  return abs;
}

/** 解析器清單：doh 必須是 https 網址，udp 必須是 IP；空陣列代表停用該方式。 */
function checkResolvers(r) {
  if (r === undefined || r === null) return undefined;
  if (typeof r !== 'object' || Array.isArray(r)) throw new PanelError(400, 'txtResolvers 格式錯誤');
  const out = {};
  for (const k of ['doh', 'udp']) {
    if (r[k] === undefined) continue;
    if (!Array.isArray(r[k]) || r[k].length > 10 || r[k].some((x) => typeof x !== 'string')) throw new PanelError(400, `txtResolvers.${k} 必須是最多 10 筆的字串陣列`);
    out[k] = r[k].map((x) => x.trim()).filter(Boolean);
    for (const x of out[k]) {
      if (k === 'udp' && !net.isIP(x)) throw new PanelError(400, `txtResolvers.udp 必須是 IP：${x}`);
      if (k === 'doh') { let u; try { u = new URL(x); } catch { u = null; } if (u?.protocol !== 'https:') throw new PanelError(400, `txtResolvers.doh 必須是 https 網址：${x}`); }
    }
  }
  return out;
}

/** 預設路徑（POSIX 為 ~/.config/devhub/…；Windows 為 %APPDATA%\devhub\…）：欄位留空時使用，介面也據此明示。 */
export function defaultPaths(p = plat) {
  return { cfEnvFile: p.userPath('cf.env'), duckdnsEnvFile: p.userPath('duckdns.env'), certDir: p.userPath('certs') };
}

/** 驗證並正規化面板送來的設定（不含 token）。路徑欄位留空＝預設路徑（預設值是 devhub 自己決定的，不套用家目錄限制）。 */
export function parseSettings(s, home = os.homedir()) {
  if (!s || typeof s !== 'object') throw new PanelError(400, '缺少設定');
  const host = String(s.host ?? '').trim().toLowerCase();
  const mode = s.mode ?? 'letsencrypt';
  if (!MODES.includes(mode)) throw new PanelError(400, `不支援的憑證模式：${mode}（支援：${MODES.join('、')}）`);
  if (!HOST_RE.test(host) && !(mode !== 'letsencrypt' && host === 'localhost')) throw new PanelError(400, `主機名稱格式不正確：${host || '空白'}`);
  const dnsProvider = s.dnsProvider ?? 'cloudflare';
  if (!PROVIDERS.includes(dnsProvider)) throw new PanelError(400, `不支援的 DNS 供應商：${dnsProvider}`);
  // domains 沒送時為 undefined：套用時沿用設定檔現有的值（只改主機或模式的舊呼叫端不會清掉額外網域）
  let domains;
  try { domains = s.domains === undefined ? undefined : validateDomains(s.domains, host); } catch (e) { throw new PanelError(400, e.message); }
  if (mode === 'letsencrypt') { try { validateTls({ dnsProvider }, host, {}, domains); } catch (e) { throw new PanelError(400, e.message); } }
  if (mode === 'custom') { checkHomePath(s.certFile, home); checkHomePath(s.keyFile, home); }
  const dflt = defaultPaths(), blank = (v) => typeof v !== 'string' || !v.trim();
  const cfEnvFile = blank(s.cfEnvFile) ? dflt.cfEnvFile : (checkEnvFilePath(s.cfEnvFile, home), s.cfEnvFile.trim());
  const duckdnsEnvFile = blank(s.duckdnsEnvFile) ? dflt.duckdnsEnvFile : (checkEnvFilePath(s.duckdnsEnvFile, home), s.duckdnsEnvFile.trim());
  const certDir = blank(s.certDir) ? dflt.certDir : (checkHomePath(s.certDir, home), s.certDir.trim());
  return {
    host, domains, mode, dnsProvider, certFile: mode === 'custom' ? s.certFile.trim() : '', keyFile: mode === 'custom' ? s.keyFile.trim() : '', cfEnvFile, duckdnsEnvFile, certDir,
    duckdnsSetIp: s.duckdnsSetIp === undefined || !!s.duckdnsSetIp, txtResolvers: checkResolvers(s.txtResolvers),
  };
}

/** 面板顯示用：目前設定（含預設值）。不含 token。 */
export function currentSettings(cfg) {
  const proxy = cfg.proxy || {}, tls = cfg.tls || {};
  return {
    host: proxy.host || '', domains: Array.isArray(proxy.domains) ? proxy.domains : [], mode: tls.mode || 'letsencrypt', certFile: tls.certFile || '', keyFile: tls.keyFile || '', dnsProvider: tls.dnsProvider || 'cloudflare',
    cfEnvFile: proxy.cfEnvFile || plat.userPath('cf.env'), duckdnsEnvFile: tls.duckdnsEnvFile || plat.userPath('duckdns.env'),
    certDir: proxy.certDir || plat.userPath('certs'), duckdnsSetIp: tls.duckdnsSetIp !== false, txtResolvers: tls.txtResolvers || {}, // 沒寫視為 true：本機開發網域一定指向 127.0.0.1
  };
}

/** 把正規化設定合併進原始設定檔內容（不動其他欄位，例如 rules、services）。 */
export function mergeSettings(raw, s) {
  const tls = { ...(raw.tls || {}), dnsProvider: s.dnsProvider, duckdnsEnvFile: s.duckdnsEnvFile };
  // 預設（true）不寫入；只保留使用者明確關閉的 false
  if (s.duckdnsSetIp) delete tls.duckdnsSetIp; else tls.duckdnsSetIp = false;
  if (s.txtResolvers) tls.txtResolvers = s.txtResolvers; else delete tls.txtResolvers;
  // 預設模式不寫入，讓設定檔維持精簡、舊設定檔不需修改
  if (s.mode === 'letsencrypt') delete tls.mode; else tls.mode = s.mode;
  if (s.mode === 'custom') { tls.certFile = s.certFile; tls.keyFile = s.keyFile; } else { delete tls.certFile; delete tls.keyFile; }
  const proxy = { ...(raw.proxy || {}), host: s.host, cfEnvFile: s.cfEnvFile, certDir: s.certDir };
  // 沒給 domains 時不動；空清單不寫入，設定檔維持精簡
  if (s.domains) { if (s.domains.length) proxy.domains = s.domains; else delete proxy.domains; }
  return { ...raw, proxy, tls };
}

/**
 * 是否需要重新申請憑證：只有主機名稱、憑證模式（或自備檔路徑）、DNS 供應商變更才要。
 * 主機名稱變更時沿用該主機既有且仍有效的憑證（force=false，省 Let's Encrypt 次數）；只換供應商則強制重新申請以驗證新供應商。
 * @returns {null | {force:boolean, reason:string}}
 */
export function reissuePlan(oldRt, newRt, env = process.env) {
  if (oldRt.mode !== newRt.mode) return { force: true, reason: `憑證模式 ${oldRt.mode} → ${newRt.mode}` };
  if (newRt.mode === 'custom' && (oldRt.certFile !== newRt.certFile || oldRt.keyFile !== newRt.keyFile)) return { force: true, reason: '自備憑證檔變更' };
  if (oldRt.host !== newRt.host) return { force: false, reason: `主機名稱 ${oldRt.host || '（無）'} → ${newRt.host}` };
  // 本機 CA 簽一張涵蓋所有網域的伺服器憑證：網域增減要重簽（不對外申請，沒有次數限制）
  if (newRt.mode === 'local-ca' && [...(oldRt.domains || [])].sort().join() !== [...(newRt.domains || [])].sort().join()) return { force: true, reason: '其他網域變更' };
  if (newRt.mode !== 'letsencrypt') return null;
  const a = providerName(oldRt.tls, env), b = providerName(newRt.tls, env);
  if (a !== b) return { force: true, reason: `DNS 供應商 ${a} → ${b}` };
  return null;
}

// ---------- token（只寫不讀）----------

/** token 格式：可印字元、無空白與引號，避免破壞 env 檔格式。錯誤訊息不含 token。 */
export function checkToken(t) {
  if (typeof t !== 'string' || !/^[\x21-\x7e]{1,512}$/.test(t) || /['"\\`$]/.test(t)) throw new PanelError(400, 'token 格式不正確（只允許可印字元，不可含空白、引號、反斜線、$、`，最長 512）');
  return t;
}

/** 原子寫入 env 檔：暫存檔 600 → rename；目錄 700。回傳前先 fsync 不必要，rename 已足夠。 */
function writeFileAtomic600(file, text) {
  const tmp = `${file}.tmp-${process.pid}`;
  try {
    fs.writeFileSync(tmp, text, { mode: 0o600 });
    plat.chmod(tmp, 0o600);
    fs.renameSync(tmp, file);
  } catch (e) { try { fs.unlinkSync(tmp); } catch { /* 暫存檔可能不存在 */ } throw e; }
}

/** 設定（value 為字串）或移除（value 為 null）env 檔中的 key，其他行原樣保留。 */
export function updateEnvVar(file, key, value) {
  ensurePrivateDir(path.dirname(file));
  let lines = [];
  try { lines = fs.readFileSync(file, 'utf8').split('\n'); if (lines.at(-1) === '') lines.pop(); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const isKey = (l) => { const m = l.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/); return m && m[1] === key; };
  const at = lines.findIndex(isKey);
  const rest = lines.filter((l, i) => !(isKey(l) && i !== at));
  const i = rest.findIndex(isKey);
  if (value === null) { if (i >= 0) rest.splice(i, 1); }
  else if (i >= 0) rest[i] = `${key}=${value}`; else rest.push(`${key}=${value}`);
  writeFileAtomic600(file, rest.length ? rest.join('\n') + '\n' : '');
}

/** 檔案目前內容（不存在為 null），供失敗時還原。僅存在記憶體。 */
const snapshot = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
const restore = (file, text) => { if (text === null) { try { fs.unlinkSync(file); } catch { /* 已不存在 */ } } else writeFileAtomic600(file, text); };

/** token 狀態：只回「是否已設定」與路徑，絕不回內容。fromEnv＝同名環境變數存在（優先於檔案）。 */
export function tokenStatus(provider, file, env = process.env) {
  let set = false;
  try { set = !!parseEnvFile(fs.readFileSync(file, 'utf8'), TOKEN_KEY[provider]); } catch { /* 讀不到視為未設定 */ }
  return { set, file, fromEnv: !!env[TOKEN_ENV[provider]] };
}

// ---------- 測試連線（唯讀）----------

const WIN_HOSTS = 'C:\\Windows\\System32\\drivers\\etc\\hosts';

/** 本機 hosts 檔路徑：Windows 與 macOS／Linux 不同。 */
export const hostsFilePath = (platform = process.platform) => (platform === 'win32' ? WIN_HOSTS : '/etc/hosts');

/**
 * 主機名稱解析結果。每個結果帶 code 與 params，讓介面依語系組句；detail 是繁體中文完整句子（CLI、MCP 使用）。
 * 本機解析不到 127.0.0.1 時，改用公開 DoH 查 A 紀錄分辨原因：
 * - 公開 DNS 已是 127.0.0.1、本機（queryLocal 直接問本機 DNS）回「沒有答案」且帶 SOA：本機 DNS 的負面快取（A 紀錄設定前查過一次），等剩餘 TTL 或清 DNS 快取即可，不建議改 hosts；
 * - 公開 DNS 已是 127.0.0.1 而本機持續查不到且不是快取：DNS rebinding 防護 → 建議改 hosts；
 * - 公開 DNS 沒有 A 紀錄或不是 127.0.0.1：要先設定 A 紀錄（DuckDNS 預設由 devhub 代為設定；關閉或 Cloudflare 時明說 devhub 不會更新，請使用者自己設），改 hosts 不是主因；
 * - 公開 DNS 也查不到：無法判斷，保守地提示 hosts。
 * @param {{resolveA?:(host:string)=>Promise<{addrs:string[], nxdomain:boolean}>, platform?:string, provider?:'duckdns'|'other'|null, setIp?:'on'|'off'|'failed'}} [o]
 *   setIp：devhub 對 DuckDNS A 紀錄的處理——on 已自動設定、off 使用者關閉、failed 設定失敗。
 *   provider：憑證模式為 Let's Encrypt 時的 DNS 供應商；其他模式為 null（沒有供應商可設 A 紀錄，只能改 hosts）。
 */
export async function checkHostResolves(host, lookup = (h) => dnsPromises.lookup(h, { all: true }), { resolveA, queryLocal, platform = process.platform, provider = null, setIp = 'off' } = {}) {
  const name = '主機名稱解析', mk = (ok, code, params, detail, fix) => ({ name, ok, code, params: { host, ...params }, detail, ...(fix ? { fix } : {}) });
  // RFC 6761：*.localhost 一律解析到 loopback，瀏覽器內建處理，不需要 hosts
  if (host === 'localhost' || host.endsWith('.localhost')) return mk(true, 'localhost', {}, `${host} 屬於 .localhost，瀏覽器會自動解析到本機，不需要修改 hosts`);
  let addrs = [], err = '';
  try { addrs = (await lookup(host)).map((a) => a.address); } catch (e) { err = e.code || e.message; }
  if (addrs.includes('127.0.0.1')) return mk(true, 'ok', { addrs: addrs.join(', ') }, `${host} → ${addrs.join(', ')}`);
  const win = platform === 'win32', file = hostsFilePath(platform);
  const seen = err ? `無法解析 ${host}（${err}）` : `${host} 解析到 ${addrs.join(', ') || '無'}，不是 127.0.0.1`;
  const hosts = win ? `請以系統管理員身分開啟 ${file}，加一行：127.0.0.1 ${host}` : `請用 sudo 編輯 ${file}，加一行：127.0.0.1 ${host}`;
  const base = { file, hostsHint: win ? 'hostsWin' : 'hostsUnix' };
  let pub = null;
  if (resolveA) { try { pub = await resolveA(host); } catch { pub = null; } }
  if (!pub) return mk(false, 'unknown', { ...base, hint: base.hostsHint }, `${seen}，且無法查詢公開 DNS 判斷原因。${hosts}`);
  if (pub.addrs.includes('127.0.0.1')) {
    let loc = null;
    if (queryLocal) { try { loc = await queryLocal(host); } catch { loc = null; } }
    // NOERROR／NXDOMAIN 都沒有答案且帶 SOA ＝ 本機 DNS 還在快取舊的「沒有記錄」；rebinding 防護的解析器不會附 SOA
    if (loc?.soa && !loc.addrs.length && (loc.rcode === 0 || loc.rcode === 3)) {
      const secs = Math.min(loc.soa.ttl, loc.soa.minimum ?? loc.soa.ttl), mins = Math.max(1, Math.ceil(secs / 60));
      const cmd = win ? 'ipconfig /flushdns' : platform === 'darwin' ? 'sudo dscacheutil -flushcache; sudo killall -HUP mDNSResponder' : 'sudo resolvectl flush-caches';
      return mk(false, 'negCache', { secs, mins, cmd }, `本機 DNS（公司或路由器）還在快取舊的「沒有記錄」（負面快取，剩餘 ${secs} 秒），約 ${mins} 分鐘內會自動生效；也可以清除本機 DNS 快取立即生效：${cmd}。不需要修改 hosts`);
    }
    return mk(false, 'blocked', { ...base, hint: base.hostsHint }, `${seen}，但公開 DNS 的 A 紀錄已是 127.0.0.1，本機持續查不到且不是快取：本機或網路的 DNS 擋下了解析（DNS rebinding 防護）。${hosts}`);
  }
  const code = pub.addrs.length ? 'wrongA' : 'noA', pubText = pub.addrs.length ? `公開 DNS 的 A 紀錄是 ${pub.addrs.join(', ')}，不是 127.0.0.1` : `公開 DNS 沒有 ${host} 的 A 紀錄（${pub.nxdomain ? 'NXDOMAIN' : '查無 A 紀錄'}）`;
  const p = { ...base, pub: pub.addrs.join(', ') };
  if (provider === 'duckdns') {
    // 自動設定開啟：測試連線已設定過，剛更新的紀錄要等公開 DNS 生效；關閉：devhub 不會動 DNS，由使用者自己設（或一次性按鈕）
    if (setIp === 'on') return mk(false, code, { ...p, hint: 'setIpWait' }, `${pubText}。devhub 剛更新過 A 紀錄時，公開 DNS 可能還沒生效，請稍後再測試`);
    if (setIp === 'failed') return mk(false, code, { ...p, hint: 'setIpFailed' }, `${pubText}。devhub 沒能更新你的 DNS 記錄（見上方的錯誤）。請自己到 https://www.duckdns.org 把 ${host} 的 IP 設為 127.0.0.1`);
    return mk(false, code, { ...p, hint: 'setIpOff' }, `${pubText}。devhub 不會更新你的 DNS 記錄（「自動把 A 紀錄設為 127.0.0.1」已關閉）。請自己到 https://www.duckdns.org 把 ${host} 的 IP 設為 127.0.0.1，或在進階區塊重新勾選，或按「現在設定 A 紀錄」（devhub tls test --set-ip）一次性設定`, 'set-ip');
  }
  if (provider) return mk(false, code, { ...p, hint: 'addA' }, `${pubText}。devhub 不會更新你的 DNS 記錄（只有 DuckDNS 的 A 紀錄可由 devhub 代為設定）。請自己到 DNS 供應商（Cloudflare：DNS → Records）新增 ${host} 的 A 紀錄，值為 127.0.0.1（Cloudflare 的 Proxy status 選 DNS only）`);
  return mk(false, code, { ...p, hint: base.hostsHint }, `${pubText}。這個網域沒有公開解析，${hosts}`);
}

/**
 * 測試連線：不申請憑證。token 優先用輸入值（未存檔），否則讀已存的。
 * Cloudflare：只讀（zone、DNS 紀錄），無法唯讀確認編輯權限時註明。
 * DuckDNS：沒有唯讀 API，改用 clear=true 清除 TXT（平時為空，A 紀錄不動）來驗證 token 與子網域。
 * setIp=true（使用者明確要求）：驗證通過後把 DuckDNS 的 A 紀錄設為 127.0.0.1，輪詢公開 DNS 等它生效，再檢查解析；只有 Let's Encrypt + DuckDNS 允許。
 * 主機名稱解析失敗時用公開 DoH 與本機 DNS 的完整回應分辨原因（見 checkHostResolves）。resolveA、queryLocal、sleep、pollMs、maxAttempts 供測試注入。
 * @returns {Promise<{name:string, ok:boolean|null, detail:string}[]>}
 */
export async function testConnection({ settings, token, setIp = false, queryLocal = (h) => queryLocalA(h), env = process.env, fetch: f = fetch, lookup, home, resolveA, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), pollMs = 3000, maxAttempts = 10 }) {
  const s = parseSettings(settings, home);
  if (setIp && !(s.mode === 'letsencrypt' && s.dnsProvider === 'duckdns')) throw new PanelError(400, "只有 Let's Encrypt 模式搭配 DuckDNS 才能由 devhub 設定 A 紀錄");
  resolveA ??= (h) => resolveAPublic(h, s.txtResolvers, { fetch: f });
  let aState = s.duckdnsSetIp ? 'on' : 'off';
  const resolves = (provider) => checkHostResolves(s.host, lookup, { resolveA, queryLocal, provider, setIp: aState });
  if (s.mode !== 'letsencrypt') {
    const checks = [];
    if (s.mode === 'local-ca') {
      const i = caInfo(expandHome(env.DEVHUB_CA_DIR || plat.userPath('ca'), home));
      checks.push({ name: '本機 CA', ok: true, detail: i.exists ? `根 CA 已建立：${i.file}（到期 ${i.notAfter.slice(0, 10)}）；瀏覽器是否信任需另外安裝，見下方指引` : '尚未建立，套用後會自動產生（私鑰權限 0600）；不需要網域或 DNS token' });
    } else {
      try {
        const c = loadCustomCert({ certFile: expandHome(s.certFile, home), keyFile: expandHome(s.keyFile, home), host: s.host });
        checks.push({ name: '自備憑證', ok: true, detail: `私鑰與憑證成對，涵蓋 ${s.host}，到期 ${c.notAfter.toISOString().slice(0, 10)}` });
      } catch (e) { checks.push({ name: '自備憑證', ok: false, detail: e.message }); }
    }
    checks.push(await resolves(null));
    return checks;
  }
  const file = expandHome(s.dnsProvider === 'duckdns' ? s.duckdnsEnvFile : s.cfEnvFile, home);
  let tk = token ? checkToken(token) : null;
  const checks = [];
  const label = s.dnsProvider === 'duckdns' ? 'DuckDNS' : 'Cloudflare', hint = tokenGuide({ provider: s.dnsProvider, host: s.host, env });
  try {
    tk ??= s.dnsProvider === 'duckdns' ? loadDuckdnsToken({ env, file, host: s.host }) : loadCloudflareToken({ env, file, host: s.host });
    if (s.dnsProvider === 'duckdns') {
      const dd = duckdnsDns({ host: s.host, token: tk, fetch: f, hint });
      await dd.removeTxt();
      checks.push({ name: 'DuckDNS token 與子網域', ok: true, code: 'duckdnsToken', detail: '子網域存在且 token 有效。限制：DuckDNS 沒有唯讀驗證 API，此測試會清除該子網域的 TXT 紀錄（平時為空）' });
      // 預設（tls.duckdnsSetIp 未關閉）或使用者明確要求（setIp）：公開 DNS 的 A 紀錄不是 127.0.0.1 時由 devhub 設定並等待生效
      if (setIp || s.duckdnsSetIp) {
        let pub = null;
        try { pub = await resolveA(s.host); } catch { /* 查不到就當作需要設定：設定是冪等的 */ }
        if (!pub?.addrs.includes('127.0.0.1')) {
          try {
            await dd.setIp();
            aState = 'on'; // 一次性設定成功：之後解析失敗是傳播問題，不是「devhub 不會更新」
            let live = false;
            for (let i = 1; i <= maxAttempts && !live; i++) {
              try { live = (await resolveA(s.host)).addrs.includes('127.0.0.1'); } catch { /* 公開 DNS 暫時查不到，繼續等 */ }
              if (!live && i < maxAttempts) await sleep(pollMs);
            }
            const secs = Math.round(maxAttempts * pollMs / 1000);
            checks.push({ name: 'DuckDNS A 紀錄', ok: true, code: 'setIp', params: { host: s.host, live, secs }, detail: `已把 ${s.host} 的 A 紀錄設為 127.0.0.1。${live ? '公開 DNS 已生效' : `等了約 ${secs} 秒公開 DNS 仍查不到，傳播可能較慢，稍後再按測試連線`}` });
          } catch (e) {
            aState = 'failed';
            checks.push({ name: 'DuckDNS A 紀錄', ok: false, code: 'setIpFail', params: { host: s.host, err: maskSecret(e.reason ?? e.message, tk) }, detail: maskSecret(e.message, tk) });
          }
        }
      }
    } else {
      const r = await cloudflareProbe({ token: tk, host: s.host, fetch: f, hint });
      checks.push({ name: 'Cloudflare zone 與權限', ok: r.canEdit !== false, detail: `找到 zone ${r.zone}，可讀取 DNS 紀錄。${r.canEdit === true ? '具備 DNS 編輯權限' : r.canEdit === false ? '但缺少 DNS 編輯權限（需要 Zone:DNS:Edit）' : '限制：無法在不寫入的情況下確認 DNS 編輯權限，申請憑證時才會實際驗證'}` });
    }
  } catch (e) { if (aState === 'on') aState = 'failed'; checks.push({ name: `${label} 驗證`, ok: false, detail: maskSecret(e.message, tk) }); }
  checks.push(await resolves(s.dnsProvider === 'duckdns' ? 'duckdns' : 'other'));
  return checks;
}

// ---------- 套用 ----------

/**
 * 套用設定。順序：驗證 → 需要重新申請憑證時要求確認 → 寫 token → （申請憑證 | 搬移憑證目錄）→ 寫設定檔。
 * 任一步失敗：還原 env 檔、不寫設定檔，丟出原錯誤；舊憑證與舊設定不受影響。
 * @param {object} o
 * @param {object} o.rt 目前執行期設定（resolveRuntime 結果）
 * @param {object} o.raw 目前使用者設定檔內容
 * @param {{settings:object, tokens?:object, clearTokens?:string[], confirmReissue?:boolean}} o.input
 * @param {{issue:(rt:object, force:boolean)=>Promise<object>, copyCerts?:(oldRt:object, newRt:object)=>void, commit:(raw:object)=>void}} o.deps
 * @returns {Promise<{rt:object, raw:object, cert:object|null, reissued:boolean}>}
 */
export async function applyTlsChange({ rt, raw, input, env = process.env, home = os.homedir(), deps }) {
  const s = parseSettings(input.settings, home);
  if (s.domains === undefined) { try { s.domains = validateDomains(raw.proxy?.domains, s.host); } catch (e) { throw new PanelError(400, e.message); } }
  const cur = currentSettings(raw);
  for (const [k, v] of Object.entries(ENV_LOCK)) if (env[v] && s[k] !== cur[k]) throw new PanelError(400, `${k} 被環境變數 ${v} 鎖定，請先移除該環境變數`);
  const tokens = input.tokens || {}, clear = input.clearTokens || [];
  for (const p of [...Object.keys(tokens), ...clear]) if (!PROVIDERS.includes(p)) throw new PanelError(400, `未知供應商：${p}`);
  for (const p of Object.keys(tokens)) if (tokens[p]) { checkToken(tokens[p]); if (clear.includes(p)) throw new PanelError(400, `${p} 不能同時輸入與清除 token`); }

  const newRaw = mergeSettings(raw, s);
  const newRt = resolveRuntime(newRaw, env, home);
  const plan = reissuePlan(rt, newRt, env);
  // Let's Encrypt 每個額外網域一張：只申請新加入的，既有的不動；移除的網域不申請（憑證檔保留）
  const added = newRt.mode === 'letsencrypt' ? newRt.domains.filter((d) => rt.mode !== 'letsencrypt' || !(rt.domains || []).includes(d)) : [];
  // 只有 Let's Encrypt 有申請次數限制，才需要二次確認；本機 CA 與自備憑證不對外申請
  const reason = [plan?.reason, added.length ? `新增網域 ${added.join('、')}` : ''].filter(Boolean).join('；');
  if ((plan || added.length) && newRt.mode === 'letsencrypt' && !input.confirmReissue) throw new PanelError(409, `需要申請憑證（${reason}）。Let's Encrypt 有申請次數限制，請確認後再套用`, { needsConfirm: true, reason });

  const fileOf = (p) => (p === 'duckdns' ? newRt.duckdnsEnvFile : newRt.cfEnvFile);
  const ops = [...Object.entries(tokens).filter(([, v]) => v).map(([p, v]) => [p, v]), ...clear.map((p) => [p, null])];
  const snaps = new Map(ops.map(([p]) => [fileOf(p), null]));
  for (const f of snaps.keys()) { try { snaps.set(f, snapshot(f)); } catch (e) { throw new PanelError(500, `無法讀取 token 檔 ${f}：${e.code || e.message}`); } }
  try {
    for (const [p, v] of ops) {
      const file = fileOf(p);
      try { updateEnvVar(file, TOKEN_KEY[p], v); } catch (e) { throw new PanelError(500, `無法寫入 ${p} token 檔 ${file}：${e.code || e.message}`); }
      // 寫完讀回確認：任何寫入失敗或被截斷都明確回報，不讓介面誤以為已存
      if (tokenStatus(p, file, {}).set !== (v !== null)) throw new PanelError(500, `${p} token 檔寫入後無法讀回，請檢查 ${file} 的權限與所在磁碟`);
    }
    let cert = null;
    if (plan) cert = await deps.issue(newRt, plan.force);
    else if (rt.certRoot !== newRt.certRoot) deps.copyCerts?.(rt, newRt);
    // 額外網域依序申請；失敗只記在該網域的結果，設定照樣寫入，之後可單獨重試（續期時會再申請）
    const domainCerts = added.length && deps.issueDomains ? await deps.issueDomains(newRt, added) : [];
    deps.commit(newRaw);
    return { rt: newRt, raw: newRaw, cert, reissued: !!plan, domainCerts };
  } catch (e) {
    for (const [f, text] of snaps) { try { restore(f, text); } catch { /* 還原失敗時保留原錯誤 */ } }
    for (const [p, v] of ops) if (v) e.message = maskSecret(e.message, v);
    throw e;
  }
}
