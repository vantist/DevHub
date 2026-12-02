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
 * @param {{path?:string, port?:number}} s
 * @param {{enabled?:boolean, host?:string, https?:{listening?:boolean}, http?:{listening?:boolean}, httpsPort?:number, httpPort?:number}} [proxy]
 */
export function serviceUrl(s, proxy) {
  if (s.path && proxy?.enabled && proxy.host) {
    if (proxy.https?.listening) return `https://${proxy.host}${proxy.httpsPort === 443 ? '' : `:${proxy.httpsPort}`}${s.path}`;
    if (proxy.http?.listening) return `http://${proxy.host}${proxy.httpPort === 80 ? '' : `:${proxy.httpPort}`}${s.path}`;
  }
  return s.port ? `http://localhost:${s.port}/` : '';
}

/** 狀態可以開啟網站（有程序在監聽）。 */
export const canOpen = (s) => ['running', 'starting', 'occupied', 'partial'].includes(s.status);
