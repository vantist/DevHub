// AI 建議面板的純邏輯（瀏覽器與測試共用）：建議套用後的設定、差異預覽、對應的既有 API 請求。
// AI 只提出建議；寫入一律經既有 API（POST／PUT /api/services、/api/stacks），由伺服器完整驗證。

/**
 * 建議套用後的完整設定。服務 update：以目前（未遮蔽的）設定為底，逐欄覆蓋，env／environment 逐個變數合併；組合為 members。
 * @param {{target:'domain'|'service'|'stack', action:'add'|'update', key:string, value:object}} change
 * @param {object|null} current 目前的設定（服務為 conf；組合為成員陣列）；新增時為 null
 */
export function mergedValue(change, current) {
  if (change.target === 'domain') return { domain: change.key };
  if (change.target === 'stack') return { members: [...change.value.members] };
  if (change.action === 'add' || !current) return { ...change.value };
  const out = { ...current, ...change.value };
  for (const k of ['env', 'environment']) if (change.value[k] && current[k]) out[k] = { ...current[k], ...change.value[k] };
  return out;
}

/**
 * 套用一項建議要呼叫的既有 API。服務的 PUT 是整份取代，所以 body 是合併後的完整設定。
 * @returns {{method:string, url:string, body:object}}
 */
export function applyRequest(change, current) {
  // 網域：current 是 GET /api/tls 的 settings（PUT 語意，整份送出），只在 domains 尾端加上新網域；Let's Encrypt 的 confirmReissue 由呼叫端補上
  if (change.target === 'domain') return { method: 'POST', url: '/api/tls/apply', body: { settings: { ...current, domains: [...(current?.domains || []), change.key] } } };
  const v = mergedValue(change, current), k = encodeURIComponent(change.key);
  if (change.target === 'stack') return change.action === 'add' ? { method: 'POST', url: '/api/stacks', body: { name: change.key, ...v } } : { method: 'PUT', url: `/api/stacks/${k}`, body: { name: change.key, ...v } };
  return change.action === 'add' ? { method: 'POST', url: '/api/services', body: { key: change.key, ...v } } : { method: 'PUT', url: `/api/services/${k}`, body: v };
}

/**
 * 第 i 項建議要等哪個網域先套用：同一輪裡還沒套用（含套用失敗）的網域會擋住服務與組合，避免服務先寫入卻沒有自己的憑證與隔離。
 * 使用者略過的網域不擋。回傳擋住的網域；可以套用時回傳 null。
 * @param {{target:string, key:string}[]} changes 該輪的建議（伺服器已依 domain → service → stack 排序）
 * @param {Record<number, 'applied'|'skipped'>} decided 各項的處理結果
 */
export function applyBlocker(changes, decided, i) {
  if (changes[i]?.target === 'domain') return null;
  const j = changes.findIndex((c, k) => c.target === 'domain' && !decided[k]);
  return j < 0 ? null : changes[j].key;
}

/** 差異預覽用的穩定文字：物件鍵排序、縮排 2；env 值遮蔽交給呼叫端（顯示用的 current 傳遮蔽過的版本）。 */
export function stableJson(v) {
  const sort = (x) => (Array.isArray(x) ? x.map(sort) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sort(x[k])])) : x);
  return v === undefined || v === null ? '' : JSON.stringify(sort(v), null, 2);
}

/**
 * 行差異（LCS）：[{op:' '|'-'|'+', text}]。設定檔只有數十行，O(n·m) 足夠。
 * @param {string} a 原文字
 * @param {string} b 新文字
 */
export function diffLines(a, b) {
  const x = a ? a.split('\n') : [], y = b ? b.split('\n') : [];
  const n = x.length, m = y.length, L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) { out.push({ op: ' ', text: x[i] }); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) out.push({ op: '-', text: x[i++] });
    else out.push({ op: '+', text: y[j++] });
  }
  while (i < n) out.push({ op: '-', text: x[i++] });
  while (j < m) out.push({ op: '+', text: y[j++] });
  return out;
}

/** 只留變動行與前後 ctx 行的上下文（其餘以 null 表示省略）。 */
export function compactDiff(lines, ctx = 2) {
  const keep = lines.map(() => false);
  lines.forEach((l, i) => { if (l.op !== ' ') for (let k = Math.max(0, i - ctx); k <= Math.min(lines.length - 1, i + ctx); k++) keep[k] = true; });
  const out = [];
  lines.forEach((l, i) => { if (keep[i]) out.push(l); else if (out.at(-1) !== null) out.push(null); });
  return out;
}


// ---------- 對話面板 ----------
/** 瀏覽器保存的對話輪數上限（localStorage）；送給 agent 的輪數另由伺服器限制。 */
export const CHAT_KEEP = 30;
const CTX_KINDS = ['general', 'service', 'stack', 'proxy'];

/** 一則附加的 context 是否合法：{kind, key?}。 */
export const validCtx = (c) => !!c && typeof c === 'object' && CTX_KINDS.includes(c.kind) && (c.kind === 'service' || c.kind === 'stack' ? typeof c.key === 'string' && !!c.key : true);

/**
 * 讀回 localStorage 的對話：格式不符的整份丟掉、每輪的欄位逐一檢查，只留最後 CHAT_KEEP 輪。
 * 進行中的輪次留著（重新整理後由面板接回輪詢或標示遺失）。
 * @param {string|null} text localStorage 的字串
 * @returns {{turns:object[], ctx:object|null}}
 */
export function parseChat(text) {
  let j; try { j = JSON.parse(text); } catch { return { turns: [], ctx: null }; }
  if (!j || typeof j !== 'object' || !Array.isArray(j.turns)) return { turns: [], ctx: null };
  const turns = j.turns.filter((x) => x && typeof x === 'object' && typeof x.q === 'string' && x.q && typeof x.id === 'string' && (x.ctx === undefined || validCtx(x.ctx))).slice(-CHAT_KEEP)
    .map((x) => ({ ...x, decided: x.decided && typeof x.decided === 'object' ? x.decided : {} }));
  return { turns, ctx: validCtx(j.ctx) ? j.ctx : null };
}

/** 一輪回答給下一輪的摘要：說明＋建議了哪些變更（與使用者是否已套用）。 */
export function answerText(turn) {
  const r = turn.result;
  if (!r) return '';
  const changes = (r.changes || []).map((c, i) => `${c.action} ${c.target} ${c.key} ${JSON.stringify(c.value)}${turn.decided?.[i] ? ` (${turn.decided[i]} by user)` : ''}`);
  return [r.summary, ...(changes.length ? ['Proposed changes:', ...changes] : [])].join('\n');
}

/**
 * 送給伺服器的前幾輪：只取成功的輪次（失敗、取消、進行中的不算），舊到新、最多 max 輪。
 * @param {object[]} turns 面板的對話
 * @param {number} max 伺服器回報的上限（GET /api/ai 的 history.turns）
 */
export function historyOf(turns, max = 6) {
  return turns.filter((x) => x.state === 'done' && x.ok && x.result).slice(-max).map((x) => ({ question: x.q, answer: answerText(x) }));
}

/**
 * 拖曳後的面板位置：至少留 margin 在視窗內（標題列一定拿得到）。
 * @returns {{x:number, y:number}}
 */
export function clampPos(x, y, w, h, vw, vh, margin = 8) {
  return { x: Math.round(Math.min(Math.max(margin, x), Math.max(margin, vw - w - margin))), y: Math.round(Math.min(Math.max(margin, y), Math.max(margin, vh - h - margin))) };
}

/**
 * 服務是否算「失敗」（行內 ✦ 改成強調的「問 AI」）：健康檢查失敗、port 被外部程序佔用、容器引擎錯誤，或最近一次啟動工作中這個服務失敗。
 * @param {object} s /api/state 的服務
 * @param {object} jobs /api/state 的 jobs
 */
export function serviceFailed(s, jobs = {}) {
  if (!s?.configured) return false;
  if (s.health === 'unhealthy' || s.status === 'occupied' || s.engineError) return true;
  return Object.values(jobs || {}).some((j) => j?.state !== 'running' && (j?.steps || []).some((x) => x.key === s.key && x.status === 'failed')) && s.status !== 'running';
}

/** 自動改選時的順序：Claude Code 優先，其次 Codex。 */
const AGENT_PREF = ['claude', 'codex'];

/**
 * 實際要用的 agent：記住的（或伺服器預設的）可用就照用；不可用（未安裝、版本不支援、無法隔離 MCP）就改選第一個可用的，
 * 讓使用者不必等送出才被拒絕。一個都不能用時回傳 null。
 * @param {{id:string, supported:boolean}[]} agents GET /api/ai 的 agents
 * @param {string|null} cur 記住的 agent
 */
export function pickAgent(agents = [], cur = null) {
  const ok = (agents || []).filter((a) => a?.supported);
  if (ok.some((a) => a.id === cur)) return cur;
  return (AGENT_PREF.map((id) => ok.find((a) => a.id === id)).find(Boolean) ?? ok[0])?.id ?? null;
}

/**
 * 提問框的按鍵判斷：Enter 送出、Shift+Enter 換行，和一般聊天室一致。
 * 輸入法選字中（isComposing，或 Safari 等只給 keyCode 229）的 Enter 只確認選字，回傳 null 交給瀏覽器。
 * @param {{key:string, shiftKey?:boolean, altKey?:boolean, isComposing?:boolean, keyCode?:number}} e keydown 事件
 * @param {string} text 目前輸入的內容
 * @param {boolean} busy 請求進行中
 * @returns {'send'|'block'|null} send：攔下並送出；block：攔下但不送（空白或進行中，也不插入換行）；null：照瀏覽器預設
 */
export function enterAction(e, text = '', busy = false) {
  if (e?.key !== 'Enter' || e.shiftKey || e.altKey || e.isComposing || e.keyCode === 229) return null;
  return String(text ?? '').trim() && !busy ? 'send' : 'block';
}
