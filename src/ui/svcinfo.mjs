// 服務列的「是誰」與「開啟網址」：純函式，方便測試。

/** 常見 agent 的顯示名稱；actor 名稱（CLI 自動辨識或 MCP client 名稱）含這些字樣就換成產品名。 */
const AGENTS = [[/claude/i, 'Claude Code'], [/codex/i, 'Codex'], [/antigravity|agy|jetski/i, 'Antigravity']];

/**
 * agent actor 的產品名：`agent:claude-code` → `Claude Code`、`mcp:codex-mcp-client` → `Codex (MCP)`。
 * 認不出來（含舊版 CLI 的 `agent`）回傳 null，呼叫端退回原本的 actor 文字。
 */
export function agentName(actor) {
  const m = /^(agent|mcp):(.+)$/.exec(actor || '');
  const hit = m && AGENTS.find(([re]) => re.test(m[2]));
  return hit ? `${hit[1]}${m[1] === 'mcp' ? ' (MCP)' : ''}` : null;
}

/**
 * 路徑的簡稱：位於已知 worktree 內（本身或子目錄，取最深的）就用分支名，否則用最後一層目錄名。worktrees 是 { repo: [{ path, branch }] }。
 * 子目錄也要認：外部程序的工作目錄、不在 git 內的 agent 回報的都可能是 worktree 底下的某一層。
 */
export function placeLabel(p, worktrees = {}) {
  if (!p) return '';
  const inside = (w) => w.branch && (p === w.path || p.startsWith(`${w.path.replace(/[\\/]+$/, '')}/`) || p.startsWith(`${w.path.replace(/[\\/]+$/, '')}\\`));
  const hit = Object.values(worktrees).flat().filter((w) => w && inside(w)).sort((a, b) => b.path.length - a.path.length)[0];
  return hit ? hit.branch : p.split(/[\\/]/).filter(Boolean).pop() || p;
}

/**
 * 服務的開啟網址：有 proxy 路徑且 proxy 在監聽 → proxy 網址（HTTPS 優先）；否則有 port → http://localhost:<port>/。都沒有回傳空字串。
 * 服務的 `host`（簡寫展開成 `<host>.<proxy.host>`）取代主機名稱；設了 `listen` 只在該 port 的 HTTPS listener 生效。
 * @param {{path?:string, port?:number, conf?:{host?:string, listen?:number}}} s
 * @param {{enabled?:boolean, host?:string, https?:{listening?:boolean}, http?:{listening?:boolean}, httpsPort?:number, httpPort?:number, listeners?:{port:number|string, state:string}[]}} [proxy]
 */
export function serviceUrl(s, proxy) {
  if (s.path && proxy?.enabled && proxy.host) {
    const h = String(s.conf?.host || '').trim().toLowerCase();
    const host = !h ? proxy.host : h.includes('.') ? h : `${h}.${proxy.host}`;
    const listen = s.conf?.listen;
    if (Number.isInteger(listen)) {
      if (proxy.listeners?.some((l) => l.port === listen && l.state === 'listening')) return `https://${host}:${listen}${s.path}`;
    } else {
      if (proxy.https?.listening) return `https://${host}${proxy.httpsPort === 443 ? '' : `:${proxy.httpsPort}`}${s.path}`;
      if (proxy.http?.listening) return `http://${host}${proxy.httpPort === 80 ? '' : `:${proxy.httpPort}`}${s.path}`;
    }
  }
  return s.kind !== 'route' && s.port ? `http://localhost:${s.port}/` : '';
}

/**
 * 服務編輯器的 listen 欄位：空白 → 未設定；數字 → 數字；其他文字原樣送出，讓伺服器驗證回報錯誤（Number 轉成 NaN 會變成 null 而被靜默忽略）。
 * @param {string|number} v
 */
export function listenInput(v) {
  const t = String(v ?? '').trim();
  if (t === '') return undefined;
  return Number.isNaN(Number(t)) ? t : Number(t);
}

/** 狀態可以開啟網站（有程序在監聽）。 */
export const canOpen = (s) => ['running', 'starting', 'occupied', 'partial'].includes(s.status);

/**
 * 管理介面網址的 hash 指令（代理錯誤頁的按鈕帶過來）：`#launch=<服務>&back=<原網址>` 詢問啟動後回原頁；`#log=<服務>` 開 Log。
 * 不認得的 hash（例如其他用途）回傳 null。
 */
export function parseLaunch(hash) {
  const p = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  if (p.get('log')) return { log: p.get('log') };
  return p.get('launch') ? { key: p.get('launch'), back: p.get('back') || '' } : null;
}

/**
 * 啟動後要回去的網址：只接受 https、沒有帳密，且主機是代理網域、它的子網域或服務宣告的 host；其他一律 null（不做任意網址的轉址）。
 * @param {string} back @param {{host?:string}} proxy @param {{conf?:{host?:string}}[]} services
 */
export function safeBack(back, proxy, services = []) {
  let u;
  try { u = new URL(back); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  const base = String(proxy?.host || '').toLowerCase(), h = u.hostname.toLowerCase();
  const hosts = services.map((s) => String(s.conf?.host || '').trim().toLowerCase()).filter((x) => x.includes('.'));
  return (base && (h === base || h.endsWith(`.${base}`))) || hosts.includes(h) ? u.href : null;
}
