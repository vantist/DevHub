// SessionStart hook：提示 devhub 有沒有在執行，stdout 會成為 session 的額外 context。
// 預設只提示；使用者開了 autoStart（devhub server autostart on）且 devhub 沒在執行時，才在背景啟動它。
// 任何失敗都只輸出提示、結束碼維持 0：hook 不可讓 agent session 出錯。
import path from 'node:path';
import { spawn } from 'node:child_process';
import { sanitizeEnv, SERVER_OWN } from '../src/shared/cleanenv.mjs';
import { fileURLToPath } from 'node:url';
import { updateNotice } from '../src/cli/pluginupdate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 動態 import：萬一 plugin 檔案不完整，載入失敗也能被 try/catch 接住
const loadDeps = () => import('../src/shared/serverctl.mjs');

/**
 * 不依賴 PATH 的 CLI 寫法：目前這個 node 的絕對路徑加 root 下的 bin/devhub.mjs。
 * 只裝 Claude 桌面 App 的機器沒有 node、devhub、claude 指令在 PATH 上，agent 只能用絕對路徑（或 MCP）。
 */
export const cliForm = (root = ROOT, execPath = process.execPath) => `"${execPath}" "${path.join(root, 'bin', 'devhub.mjs')}"`;

/** 向執行中的 devhub 取一次 /api/state（hook 的唯一一次 API 呼叫）；任何失敗（逾時、舊伺服器、token）都回 null，不影響 hook。 */
export async function defaultHubState(port, env = process.env, timeoutMs = 2000) {
  let timer;
  try {
    const { createClient } = await import('../src/cli/cli.mjs');
    const client = createClient({ url: `http://127.0.0.1:${port}`, actor: 'agent:hook', env });
    return await Promise.race([client.get('/api/state'), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), timeoutMs); })]);
  } catch { return null; } finally { clearTimeout(timer); }
}

/** 「所在 worktree 已被刪除」的服務 key；state 為 null（查不到）回空陣列。 */
export const goneFromState = (st) => (st?.services || []).filter((x) => x.worktreeMissing).map((x) => x.key);

/** 向執行中的 devhub 查「所在 worktree 已被刪除」的服務 key；任何失敗都回空陣列，不影響 hook。 */
export const defaultGoneServices = async (port, env = process.env, timeoutMs = 2000) => goneFromState(await defaultHubState(port, env, timeoutMs));

/** 有服務跑在已刪除的 worktree 時附加的提示（先問使用者再切換）。 */
export const goneHint = (keys) => (keys.length ? ` WARNING: ${keys.join(', ')} ${keys.length > 1 ? 'are' : 'is'} running from a worktree that was deleted. Tell the user and ask before switching: devhub restart <service> --worktree <main checkout or another worktree>, or devhub stop <service>. devhub status shows worktreeMissing.` : '');

/**
 * 依目前目錄決定專案層提示（純函式，相依可注入）：
 * - repo 已有登錄的服務：說明由 devhub 管理（key、port、在哪個 worktree 執行），測試前用 restart --here。
 * - repo 沒有任何服務、且看起來是 Web 專案：建議先 service suggest，使用者確認才 service add。
 * - 其他（不在已登錄的 worktree、非 Web、查不到）：空字串。
 * @param {object|null} state /api/state；null＝查不到
 * @param {string} cwd session 的目前目錄
 * @param {{findWorktree:Function, suggest:Function}} deps
 */
export function projectHint(state, cwd, { findWorktree, suggest }) {
  try {
    const hit = state?.worktrees ? findWorktree(state.worktrees, cwd) : null;
    if (!hit?.repo) return '';
    const own = (state.services || []).filter((s) => s.repo === hit.repo && s.kind !== 'container' && s.kind !== 'compose');
    if (own.length) {
      const branchOf = (p) => Object.values(state.worktrees).flat().find((w) => w.path === p)?.branch || String(p).split(/[\\/]/).pop();
      const where = (s) => (s.runningWorktree ? `running in ${branchOf(s.runningWorktree)}${s.runningWorktree === hit.path ? ' (this worktree)' : ''}` : 'stopped');
      return ` This project's dev servers are managed by devhub (${own.map((s) => `${s.key}${s.port ? ` :${s.port}` : ''} ${where(s)}`).join('; ')}). To test, run devhub restart --here --reason "<what you test, which PR or branch>"; do not start your own server or pick another port. Port in use: devhub status first. Server output: devhub logs <service>.`;
    }
    if ((state.services || []).some((s) => s.repo === hit.repo)) return ''; // 只有容器服務：不判斷 Web
    return suggest(hit.path).candidates.length ? ' This project is not in devhub yet. When you need to start a server to verify or to initialize, first run devhub service suggest --here, show the user the prefilled config and ask whether to add it; run devhub service add only after they confirm.' : '';
  } catch { return ''; }
}

const loadProjectDeps = async () => ({ findWorktree: (await import('../src/cli/cli.mjs')).findWorktree, suggest: (await import('../src/server/suggest.mjs')).suggestServices });

/**
 * 產生要輸出的提示（一行）。所有相依可注入，測試不必起程序。
 * @param {object} [o]
 * @param {number} [o.waitMs] autoStart 啟動後最多等多久確認管理 API 可用（hook 總時間需小於 hooks.json 的 timeout）
 * @returns {Promise<string>} 永遠回傳字串，不丟例外
 */
export async function sessionHint({ env = process.env, root = ROOT, load = loadDeps, spawnFn = spawn, waitMs = 8000, pollMs = 250, goneServices, hubState = defaultHubState, cwd = process.cwd(), projectDeps = loadProjectDeps } = {}) {
  try {
    const d = await load();
    const port = d.managementPort(env), paths = d.serverPaths(env);
    const st = await d.inspect({ port, file: paths.file, runtimeDir: paths.runtime, roots: [root] });
    if (st.unknown) return `devhub status unknown: port ${port} is not answering (it may be starting or busy). Retry shortly; do not start or restart it yourself.`;
    if (st.occupied) return `devhub unavailable: port ${port} is held by a non-devhub process. Report this to the user.`;
    if (st.running) {
      const upd = d.updateHint(st, { root, version: d.readVersion(root), hash: d.hashSource?.(root) });
      const state = await hubState(port, env); // 唯一一次 API 呼叫：已刪除 worktree 與專案提示共用
      const gone = goneServices ? await goneServices(port, env) : goneFromState(state);
      let project = '';
      try { project = projectHint(state, cwd, await projectDeps()); } catch { /* 專案提示失敗不影響 hook */ }
      return `devhub is running. Use the devhub skill (not your own npm run dev / dotnet run) to run, test and read logs of local dev servers. No devhub/node on PATH (e.g. only the Claude app installed)? CLI: ${cliForm(root)} <command>, or the MCP tools.${upd ? `（${upd}）` : ''}${goneHint(gone)}${project}`;
    }
    if (!d.readAutoStart(paths.config)) {
      return 'devhub is installed but not running. It manages this machine\'s local dev servers: when you need to run or test a server, ask the user whether to start devhub (/devhub:start or `devhub server start`; run it for them only after they agree, with the MCP tool devhub_server start or ' + cliForm(root) + ' server start when devhub is not on PATH), then use the devhub skill. Do not start devhub or your own dev server on your own, and do not pick another port. To start it automatically at session start: `devhub server autostart on`.';
    }
    const child = spawnFn(process.execPath, [path.join(root, 'bin', 'devhub.mjs'), 'server', 'start', '--json'], { detached: true, stdio: 'ignore', windowsHide: true, env: sanitizeEnv(env, { passthrough: SERVER_OWN }) });
    child.on?.('error', () => {}); // 啟動失敗交給 server.log，不影響 session
    child.unref?.();
    const end = Date.now() + waitMs;
    while (Date.now() < end) {
      if ((await d.probe(port)).kind === 'devhub') return 'devhub was not running; started it per the autoStart setting. It is ready.';
      await sleep(pollMs);
    }
    return `devhub was not running; starting it in the background per the autoStart setting (the first start may install dependencies). Try again shortly; if it fails, read ${paths.log}.`;
  } catch (e) {
    return `devhub status unknown (check failed: ${e?.message ?? e}). If you need it, ask the user; do not start it on your own.`;
  }
}

/**
 * 依 client 產生 hook 的 stdout：Claude Code 以純文字當 context；
 * Antigravity（`--agy`）要求 stdout 是 JSON，用 `injectSteps` 注入開場訊息。
 * @param {string} text 提示文字
 * @param {boolean} agy 是否為 Antigravity 格式
 * @returns {string}
 */
export function formatHint(text, agy) {
  return agy ? JSON.stringify({ injectSteps: [{ userMessage: text }] }) : text;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(formatHint([await sessionHint(), updateNotice()].filter(Boolean).join(' '), process.argv.includes('--agy')));
}
