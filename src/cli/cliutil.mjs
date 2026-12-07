// CLI 共用小工具：exit code、錯誤型別、表格、--set 解析、破壞性操作的 --yes 確認。cli.mjs 與 cli-admin.mjs 共用（避免循環引用）。
import readline from 'node:readline/promises';

/** exit code：0 成功；1 操作失敗或伺服器回錯；2 用法錯誤；3 衝突（需 --force-switch／--switch／--keep-existing）；4 連不到 devhub；5 服務被其他 session 保留（不可用 --force-switch 覆寫）；6 管理 API 的 port 被非 devhub 的程序占用（server 指令）；7 無法確認管理 API 的 port 是不是 devhub（逾時，稍後重試）；8 需要確認（破壞性或對外操作缺 --yes，或會重新申請憑證缺 --reissue）。 */
export const EXIT = { OK: 0, FAIL: 1, USAGE: 2, CONFLICT: 3, DOWN: 4, CLAIMED: 5, BUSY: 6, UNKNOWN: 7, CONFIRM: 8 };

export class CliError extends Error {
  constructor(message, code = EXIT.FAIL, extra = {}) { super(message); this.code = code; this.extra = extra; }
}
export const usage = (m) => new CliError(m, EXIT.USAGE);
export const enc = encodeURIComponent;

/** 時間參數：`90`（秒）、`30m`、`2h`；回傳秒數。name 只用在錯誤訊息（--ttl、--wait-claim）。 */
export function parseDuration(v, name = 'ttl') {
  const m = /^(\d+)([smh]?)$/.exec(String(v));
  if (!m || Number(m[1]) < 1) throw usage(`--${name} 格式：秒數，或 30m、2h`);
  return Number(m[1]) * { '': 1, s: 1, m: 60, h: 3600 }[m[2]];
}

/** --wait-claim 上限（秒）：等別人的保留不該無限期阻塞；與預設保留時間相同。 */
export const WAIT_CLAIM_MAX_SEC = 30 * 60;

export const intOpt = (v, name, min) => { const n = Number(v); if (!Number.isInteger(n) || n < min) throw usage(`--${name} 必須是 ≥ ${min} 的整數`); return n; };

/** 純文字表格：欄寬依內容對齊。 */
export function table(rows, cols) {
  const w = cols.map(([h, f]) => Math.max(h.length, ...rows.map((r) => String(f(r)).length)));
  const line = (cells) => cells.map((c, i) => String(c).padEnd(w[i])).join('  ').trimEnd();
  return [line(cols.map(([h]) => h)), ...rows.map((r) => line(cols.map(([, f]) => f(r))))].join('\n');
}

const FORBIDDEN_KEYS = ['__proto__', 'constructor', 'prototype'];

/** `--set` 的值：能解析成 JSON（數字、true／false／null、物件、陣列）就用 JSON，否則當文字；`env.*` 底下一律是文字（環境變數的值必須是字串）。 */
function setValue(path, raw) {
  if (path[0] === 'env') return raw;
  try { return JSON.parse(raw); } catch { return raw; }
}

/**
 * 把 `key=value`（可用 `a.b.c` 指到巢狀欄位）套到物件複本上；不改原物件。
 * @param {object} base
 * @param {string[]} sets 例：['port=3000', 'env.PORT=3000', 'prestart=[{"cmd":"npm i"}]']
 */
export function applySets(base, sets = [], unsets = []) {
  const out = structuredClone(base ?? {});
  for (const s of sets) {
    const i = s.indexOf('=');
    if (i < 1) throw usage(`--set 格式：key=value（收到 ${s}）`);
    const path = s.slice(0, i).split('.');
    if (path.some((p) => !p || FORBIDDEN_KEYS.includes(p))) throw usage(`--set 的欄位名稱不合法：${s.slice(0, i)}`);
    let o = out;
    for (const p of path.slice(0, -1)) { if (!o[p] || typeof o[p] !== 'object' || Array.isArray(o[p])) o[p] = {}; o = o[p]; }
    o[path.at(-1)] = setValue(path, s.slice(i + 1));
  }
  for (const field of unsets) {
    const path = field.split('.');
    if (path.some((p) => !p || FORBIDDEN_KEYS.includes(p))) throw usage(`--unset 的欄位名稱不合法：${field}`);
    const parent = path.slice(0, -1).reduce((o, key) => Object.hasOwn(o ?? {}, key) ? o[key] : undefined, out);
    if (parent && typeof parent === 'object' && !Array.isArray(parent)) delete parent[path.at(-1)];
  }
  return out;
}

/**
 * 破壞性或對外操作的確認：有 --yes 直接過；互動終端機詢問；其他（非互動）一律拒絕並說明原因，exit 7。
 * @param {{opts:{yes?:boolean}, stdin:any, stderr?:any}} ctx
 * @param {string} what 要做什麼與影響（會原樣放進提示與錯誤）
 */
export async function confirm(ctx, what) {
  if (ctx.opts.yes) return;
  if (ctx.stdin?.isTTY && ctx.stderr?.isTTY) {
    const rl = readline.createInterface({ input: ctx.stdin, output: ctx.stderr });
    try { if (/^y(es)?$/i.test((await rl.question(`${what}。確定要執行嗎？[y/N] `)).trim())) return; } finally { rl.close(); }
    throw new CliError('已取消', EXIT.CONFIRM);
  }
  throw new CliError(`${what}。非互動模式需要 --yes 才會執行（請先取得使用者同意）`, EXIT.CONFIRM);
}
