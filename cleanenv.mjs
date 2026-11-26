// 子程序環境清理：agent session 的變數（token、session id、socket 等）不可帶進長期執行的 devhub 與它啟動的程序。
// session 結束後這些值會失效，沿用只會讓 orca 等 CLI 失敗；token 帶進 daemon 也是不必要的外洩面。

/** 被移除的前綴（不分大小寫）：agent／IDE session 注入的變數。 */
export const REMOVE_PREFIXES = ['ORCA_', 'CLAUDE_', 'CLAUDECODE', 'CODEX_', 'ANTHROPIC_', 'AGY_', 'ANTIGRAVITY_'];
/** 被移除的後綴：一般的憑證變數。 */
export const REMOVE_SUFFIXES = ['_TOKEN', '_SECRET', '_API_KEY'];
/** 一律保留（優先於移除規則）：系統基本變數、代理設定、NODE_*、devhub 自己的 DEVHUB_*。 */
const KEEP = /^(PATH|HOME|USER|LOGNAME|LANG|LC_[A-Z_]+|TMPDIR|SHELL|TERM|(HTTPS?|ALL|NO)_PROXY|NODE_.*|DEVHUB_.*)$/i;
/** devhub 伺服器自己要讀的變數（只在啟動伺服器時保留；服務與外部指令的子程序仍會移除）。 */
export const SERVER_OWN = ['ORCA_CLI_COMMAND', 'CLOUDFLARE_API_TOKEN', 'DUCKDNS_TOKEN'];

/** services.json 頂層 server.envPassthrough（字串陣列）；壞掉的設定視為空。 */
export const envPassthroughOf = (raw) => (Array.isArray(raw?.server?.envPassthrough) ? raw.server.envPassthrough.filter((s) => typeof s === 'string' && s) : []);

/** 讀設定檔的 envPassthrough；檔案不存在或壞掉都回空（清理不可因設定問題失敗）。 */
export function readEnvPassthrough(file, readFile) {
  try { return envPassthroughOf(JSON.parse(readFile(file))); } catch { return []; }
}

/** 這個變數名稱是否該被移除。 */
export function isStripped(name, passthrough = []) {
  const n = name.toUpperCase();
  if (passthrough.some((p) => p.toUpperCase() === n) || KEEP.test(name)) return false;
  return REMOVE_PREFIXES.some((p) => n.startsWith(p)) || REMOVE_SUFFIXES.some((s) => n.endsWith(s));
}

/**
 * 回傳清理過的新環境（不改原物件）。
 * @param {Record<string,string|undefined>} env
 * @param {{passthrough?:string[]}} [o] passthrough：設定 server.envPassthrough 允許通過的名稱（不分大小寫）
 */
export function sanitizeEnv(env, { passthrough = [] } = {}) {
  return Object.fromEntries(Object.entries(env).filter(([k]) => !isStripped(k, passthrough)));
}
