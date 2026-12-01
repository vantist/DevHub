// 可重現的執行環境：envFile（.env 類檔案）、工具版本需求（requires，含從 .nvmrc／global.json 等自動偵測）、環境快照的遮蔽。
// 純邏輯：檔案系統與外部指令皆可注入。不安裝任何東西，只檢查並給出建議。
import path from 'node:path';
import { isSafeRelPath } from './svc.mjs';
import { maskValue } from '../shared/config.mjs';

const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

// ---------- .env 解析 ----------
/**
 * 解析 .env 內容：`KEY=VALUE`、`export KEY=VALUE`、`#` 註解、空行；
 * 雙引號值支援 \n \t \" \\ 跳脫，單引號值原樣；未加引號的值遇到空白＋# 視為行內註解。不做變數展開。
 * 格式錯誤丟 Error（只指出行號，不回顯值，避免秘密進入錯誤訊息）。
 * @returns {Record<string,string>}
 */
export function parseEnvFile(text) {
  const out = {};
  String(text).replace(/^\uFEFF/, '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) throw new Error(`第 ${i + 1} 行不是 KEY=VALUE 格式`);
    let v = m[2];
    if (v.startsWith('"')) {
      const end = /(?<!\\)"/.exec(v.slice(1));
      if (!end) throw new Error(`第 ${i + 1} 行的雙引號沒有結尾`);
      v = v.slice(1, 1 + end.index).replace(/\\([ntr"\\])/g, (_, c) => ({ n: '\n', t: '\t', r: '\r', '"': '"', '\\': '\\' })[c]);
    } else if (v.startsWith("'")) {
      const end = v.indexOf("'", 1);
      if (end < 0) throw new Error(`第 ${i + 1} 行的單引號沒有結尾`);
      v = v.slice(1, end);
    } else v = v.replace(/\s+#.*$/, '').trim();
    out[m[1]] = v;
  });
  return out;
}

/**
 * 標準化 envFile：字串、或清單（每項字串或 `{path, required}`）；路徑相對於 worktree 且不可含 ..。
 * required 預設 true（檔案不存在就無法啟動）；`required:false` 時不存在就略過。回傳 [{path, required}]，未設回傳 undefined。
 * 寫回設定時請用 envFileForStore，只有預設值時存成字串／字串陣列。
 */
export function normalizeEnvFile(input) {
  if (input === undefined || input === null || input === '' || (Array.isArray(input) && !input.length)) return undefined;
  const list = (Array.isArray(input) ? input : [input]).map((x) => {
    const o = typeof x === 'string' ? { path: x } : x;
    const p = typeof o?.path === 'string' ? o.path.trim() : '';
    if (!p) throw new Error('envFile 每一項必須是檔案路徑，或 {path, required}');
    if (!isSafeRelPath(p)) throw new Error(`envFile 必須是 worktree 內的相對路徑（不可含 ..）：${p}`);
    if (o.required !== undefined && typeof o.required !== 'boolean') throw new Error(`envFile ${p} 的 required 必須是 true 或 false`);
    return { path: p, required: o.required !== false };
  });
  return list;
}

/** 寫回設定檔的樣子：全是預設（required）就存成字串或字串陣列。 */
export function envFileForStore(list) {
  if (!list) return undefined;
  const simple = list.every((f) => f.required);
  const v = list.map((f) => (simple ? f.path : f.required ? f.path : { path: f.path, required: false }));
  return v.length === 1 && typeof v[0] === 'string' ? v[0] : v;
}

/**
 * 讀取 envFile：依序讀取，後面的檔案覆蓋前面的；回傳 `{vars, sources}`（sources 記錄每個變數來自哪個檔）。
 * 必要的檔案不存在、無法讀取或格式錯誤，丟出指明檔案的錯誤。
 * @param {string} root worktree 路徑
 * @param {{path:string, required:boolean}[]} files
 * @param {{read:(p:string)=>string}} fsx 讀檔（不存在丟 code=ENOENT 的錯誤）
 */
export function loadEnvFiles(root, files, fsx) {
  const vars = {}, sources = {};
  for (const f of files ?? []) {
    let text;
    try { text = fsx.read(path.join(root, f.path)); } catch (e) {
      if (e.code === 'ENOENT' && !f.required) continue;
      throw new Error(e.code === 'ENOENT' ? `envFile 找不到：${f.path}（相對於 worktree ${root}；若可有可無請設 {"path":"${f.path}","required":false}）` : `envFile ${f.path} 無法讀取：${e.message}`);
    }
    let parsed;
    try { parsed = parseEnvFile(text); } catch (e) { throw new Error(`envFile ${f.path}：${e.message}`); }
    for (const [k, v] of Object.entries(parsed)) { vars[k] = v; sources[k] = f.path; }
  }
  return { vars, sources };
}

/**
 * 服務最終「宣告的」環境變數與來源：優先序（低 → 高）envFile（後面的檔覆蓋前面）→ 設定檔的 env。
 * 另外還有 devhub 清理過的繼承環境（最低），不在這裡列出。
 * @returns {{vars:Record<string,string>, sources:Record<string,string>}} sources 值為檔名或 'env'
 */
export function mergeServiceEnv(fileResult, env = {}) {
  const vars = { ...fileResult.vars, ...env }, sources = { ...fileResult.sources };
  for (const k of Object.keys(env)) sources[k] = 'env';
  return { vars, sources };
}

/** 名稱像秘密（token、secret、password、api key…）的值遮成 ***；其餘只遮網址內的帳密（postgres://u:***@host）。 */
export const maskEnv = (vars) => Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, maskValue(k, v)]));

/** 值已被遮蔽（`***` 或網址內 `:***@`）：不可當成真實值存回設定檔。 */
export const isMaskedValue = (v) => typeof v === 'string' && (v === '***' || /:\*\*\*@/.test(v));

/**
 * 服務設定的顯示版本：env、容器 environment、build.args 的值依 maskEnv 遮蔽，其餘原樣；不改原物件。
 * /api/state 的 conf 預設用它（要原值加 reveal）。
 */
export function maskServiceConf(conf) {
  if (!conf || typeof conf !== 'object') return conf;
  const out = { ...conf };
  for (const k of ['env', 'environment']) if (out[k] && typeof out[k] === 'object') out[k] = maskEnv(out[k]);
  if (out.build && typeof out.build === 'object' && out.build.args) out.build = { ...out.build, args: maskEnv(out.build.args) };
  return out;
}

// ---------- 版本比對 ----------
const partsOf = (s) => (s.match(/\d+/g) ?? []).map(Number);
/** 從工具輸出取第一個版本號 `1.2.3`（至少 major）；找不到回傳 null。 */
export function extractVersion(text) {
  const m = /(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(String(text));
  return m ? [m[1], m[2] ?? 0, m[3] ?? 0].map(Number) : null;
}
/** 前 n 段的比較（缺的段落視為 0）。 */
const cmpN = (v, p, n = p.length) => { for (let i = 0; i < n; i++) { const d = (v[i] ?? 0) - (p[i] ?? 0); if (d) return Math.sign(d); } return 0; };

const TOKEN = /(>=|<=|>|<|=|\^|~)?\s*v?(\d+|x|\*)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?/gy;
/**
 * 解析版本需求為比較子清單（空白或逗號分隔＝全部都要符合）：
 * `22`／`22.1`（前綴相符，22 即 22.x.y）、`22.x`、`>=22`、`>=22.1 <24`、`^22.1`（同 major 且 ≥）、`~22.1`（同 minor 且 ≥）。
 * 無法比對的寫法（lts/*、latest、system）丟 Error。
 */
export function parseRange(spec) {
  const s = String(spec ?? '').trim();
  if (!s) throw new Error('版本需求不可空白');
  const out = [];
  TOKEN.lastIndex = 0;
  let pos = 0;
  while (pos < s.length) {
    while (pos < s.length && /[\s,]/.test(s[pos])) pos++;
    if (pos >= s.length) break;
    TOKEN.lastIndex = pos;
    const m = TOKEN.exec(s);
    if (!m) throw new Error(`無法解析的版本需求：${s}（支援 22、22.1、>=22、>=22.1 <24、^22.1、~22.1）`);
    pos = TOKEN.lastIndex;
    const nums = [];
    for (const p of m.slice(2)) { if (p === undefined || p === 'x' || p === '*') break; nums.push(Number(p)); }
    out.push({ op: m[1] || '=', parts: nums });
  }
  if (!out.length) throw new Error(`無法解析的版本需求：${s}`);
  return out;
}

/** 版本（陣列）是否符合需求字串。 */
export function satisfies(version, spec) {
  return parseRange(spec).every(({ op, parts }) => {
    switch (op) {
      case '=': return cmpN(version, parts) === 0;
      case '>=': return cmpN(version, parts) >= 0;
      case '>': return cmpN(version, parts) > 0;
      case '<=': return cmpN(version, parts) <= 0;
      case '<': return cmpN(version, parts) < 0;
      case '^': return version[0] === (parts[0] ?? 0) && cmpN(version, parts, 3) >= 0;
      default: return (version[0] === (parts[0] ?? 0) && (parts.length < 2 || version[1] === parts[1])) && cmpN(version, parts, 3) >= 0; // ~
    }
  });
}

// ---------- requires ----------
const TOOL_ALIAS = { nodejs: 'node', golang: 'go' };
const KNOWN_TOOLS = ['node', 'dotnet', 'python', 'go', 'java', 'ruby', 'rust', 'deno', 'bun', 'pnpm', 'yarn', 'npm', 'php'];
const TOOL_RE = /^[A-Za-z0-9][A-Za-z0-9_.+-]{0,39}$/;
/** 取版本的指令（沒列出的工具用 `<工具> --version`）；多個候選依序嘗試。 */
const PROBES = { python: [['python3', '--version'], ['python', '--version']], go: [['go', 'version']], java: [['java', '-version']], rust: [['rustc', '--version']] };

/**
 * 標準化 requires：`{ "node": ">=22", "dotnet": "10" }`；工具名稱只能用英數與 `_.+-`，版本需求必須能解析。
 * 沒設或空物件回傳 undefined。
 */
export function normalizeRequires(input) {
  if (input === undefined || input === null) return undefined;
  if (typeof input !== 'object' || Array.isArray(input)) throw new Error('requires 必須是 {工具: 版本需求} 物件，例如 {"node": ">=22"}');
  const out = {};
  for (const [tool, spec] of Object.entries(input)) {
    const name = TOOL_ALIAS[tool] ?? tool;
    if (!TOOL_RE.test(tool)) throw new Error(`requires 的工具名稱無效：${tool}`);
    const v = typeof spec === 'number' ? String(spec) : spec;
    if (typeof v !== 'string') throw new Error(`requires.${tool} 必須是版本需求文字，例如 ">=22"`);
    try { parseRange(v); } catch (e) { throw new Error(`requires.${tool}：${e.message}`); }
    out[name] = v.trim();
  }
  return Object.keys(out).length ? out : undefined;
}

const firstLine = (t) => String(t).split(/\r?\n/).map((l) => l.replace(/#.*$/, '').trim()).find(Boolean) ?? '';

/** 單一版本檔 → [{tool, spec}]；格式不認得時回傳空陣列。 */
function readVersionFile(name, text) {
  if (name === '.nvmrc' || name === '.node-version') return [{ tool: 'node', spec: firstLine(text) }];
  if (name === 'global.json') {
    let v;
    try { v = JSON.parse(text)?.sdk?.version; } catch (e) { throw new Error(`global.json 不是有效的 JSON：${e.message}`); }
    return typeof v === 'string' ? [{ tool: 'dotnet', spec: `^${v}` }] : []; // global.json 的 rollForward 規則較複雜，以「同 major、不低於」近似
  }
  if (name === '.tool-versions') {
    return text.split(/\r?\n/).map((l) => l.replace(/#.*$/, '').trim().split(/\s+/)).filter((p) => p.length >= 2 && p[0]).map(([t, v]) => ({ tool: t, spec: v }));
  }
  // mise.toml：只讀 [tools] 表的 `名稱 = "版本"`、`名稱 = ["版本", …]`（取第一個）、`名稱 = { version = "版本" }`
  const out = [];
  let inTools = false;
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.replace(/\s#.*$/, '').trim();
    if (/^\[.*\]$/.test(l)) { inTools = l === '[tools]'; continue; }
    if (!inTools || !l) continue;
    const m = /^["']?([^"'=\s]+)["']?\s*=\s*(.+)$/.exec(l);
    const v = m && /["']([^"']+)["']/.exec(m[2].startsWith('{') ? (/version\s*=\s*(["'][^"']+["'])/.exec(m[2])?.[1] ?? '') : m[2]);
    if (m && v) out.push({ tool: m[1], spec: v[1] });
  }
  return out;
}

const VERSION_FILES = ['mise.toml', '.mise.toml', '.tool-versions', '.nvmrc', '.node-version', 'global.json'];

/**
 * 掃描目錄下的版本檔，回傳 `[{tool, spec, source, verifiable}]`。dirs 由近到遠（例如 cwd、worktree 根），
 * 同一個工具以最先找到者為準；只認常見工具（node、dotnet、python、go、java…）。無法比對的寫法（lts/*、system）verifiable=false。
 * @param {string[]} dirs 絕對路徑
 * @param {{read:(p:string)=>string}} fsx 不存在丟 ENOENT
 */
export function detectRequires(dirs, fsx) {
  const found = new Map();
  for (const dir of dirs) {
    for (const name of VERSION_FILES) {
      let text;
      try { text = fsx.read(path.join(dir, name)); } catch (e) { if (e.code === 'ENOENT' || e.code === 'EISDIR') continue; throw new Error(`${name} 無法讀取：${e.message}`); }
      for (const { tool: t, spec } of readVersionFile(name, text)) {
        const tool = TOOL_ALIAS[t] ?? t;
        if (!KNOWN_TOOLS.includes(tool) || found.has(tool) || !spec) continue;
        let verifiable = true;
        try { parseRange(spec); } catch { verifiable = false; }
        found.set(tool, { tool, spec, source: path.relative(dirs[dirs.length - 1], path.join(dir, name)).replaceAll('\\', '/') || name, verifiable });
      }
    }
  }
  return [...found.values()];
}

/** 工具版本不符或找不到時的建議（不自動安裝）。mise 有裝時另附 `mise exec` 的寫法。 */
export function suggestFix({ tool, spec, found }, { mise = false } = {}) {
  const ver = spec.replace(/^[^\d]*/, '').split(/[\s,]/)[0] || spec;
  const tips = [];
  if (tool === 'node') tips.push(`nvm install ${ver} && nvm use ${ver}`, `fnm use ${ver}`);
  tips.push(`mise use ${tool}@${ver}`, `asdf install ${TOOL_ALIAS_REV[tool] ?? tool} ${ver}`);
  if (tool === 'dotnet') tips.unshift(`安裝 .NET SDK ${ver} 後讓 PATH 找到它（例如 dotnet-install 或 brew）`);
  if (mise) tips.push(`或把服務 cmd 改成 mise exec ${tool}@${ver} -- <原本的指令>`);
  return `${found ? `目前是 ${found}` : '找不到這個工具'}；可用：${tips.join('、')}（devhub 不會自動安裝）。注意：devhub 服務用的是 devhub 啟動時的 PATH，切換版本後需重啟 devhub 才會生效。`;
}
const TOOL_ALIAS_REV = { node: 'nodejs', go: 'golang' };

/**
 * 讀取已安裝的工具版本。run(file, args, {timeout, env, cwd}) 回傳 {stdout, stderr}。找不到或輸出看不出版本回傳 null。
 * @returns {Promise<string|null>} 例如 "22.11.0"
 */
export async function readToolVersion(tool, run, opts = {}) {
  for (const [file, ...args] of PROBES[tool] ?? [[tool, '--version']]) {
    try {
      const r = await run(file, args, { timeout: 5000, ...opts });
      const v = extractVersion(`${r.stdout ?? ''}\n${r.stderr ?? ''}`);
      if (v) return v.join('.');
    } catch { /* 找不到指令或逾時：換下一個候選；全部失敗代表沒裝 */ }
  }
  return null;
}

/**
 * 檢查工具版本。explicit（設定檔 requires）不符就是 error；detected（版本檔自動偵測）不符只是 warning，因為舊設定沒有宣告過需求。
 * @param {{explicit?:Record<string,string>, detected?:object[], run:Function, runOpts?:object, hasMise?:()=>Promise<boolean>}} o
 * @returns {Promise<{checks:object[], errors:string[], warnings:string[]}>}
 */
export async function checkRequires({ explicit = {}, detected = [], run, runOpts = {}, hasMise = async () => false }) {
  const rows = [
    ...Object.entries(explicit).map(([tool, spec]) => ({ tool, spec, source: 'requires', explicit: true, verifiable: true })),
    ...detected.filter((d) => !(d.tool in explicit)).map((d) => ({ ...d, explicit: false })),
  ];
  const checks = [], errors = [], warnings = [];
  let mise;
  for (const r of rows) {
    const found = await readToolVersion(r.tool, run, runOpts);
    const ok = !r.verifiable ? null : found !== null && satisfies(found.split('.').map(Number), r.spec);
    const c = { tool: r.tool, required: r.spec, source: r.source, found, ok };
    checks.push(c);
    if (ok !== false) continue;
    mise ??= await hasMise().catch(() => false);
    const msg = `需要 ${r.tool} ${r.spec}（來源 ${r.source}）：${suggestFix({ tool: r.tool, spec: r.spec, found }, { mise })}`;
    c.hint = msg;
    (r.explicit ? errors : warnings).push(msg);
  }
  return { checks, errors, warnings };
}
