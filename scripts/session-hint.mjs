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

/** 向執行中的 devhub 查「所在 worktree 已被刪除」的服務 key；任何失敗（逾時、舊伺服器、token）都回空陣列，不影響 hook。 */
export async function defaultGoneServices(port, env = process.env, timeoutMs = 2000) {
  let timer;
  try {
    const { createClient } = await import('../src/cli/cli.mjs');
    const client = createClient({ url: `http://127.0.0.1:${port}`, actor: 'agent:hook', env });
    const st = await Promise.race([client.get('/api/state'), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), timeoutMs); })]);
    return (st.services || []).filter((x) => x.worktreeMissing).map((x) => x.key);
  } catch { return []; } finally { clearTimeout(timer); }
}

/** 有服務跑在已刪除的 worktree 時附加的提示（先問使用者再切換）。 */
export const goneHint = (keys) => (keys.length ? ` WARNING: ${keys.join(', ')} ${keys.length > 1 ? 'are' : 'is'} running from a worktree that was deleted. Tell the user and ask before switching: devhub restart <service> --worktree <main checkout or another worktree>, or devhub stop <service>. devhub status shows worktreeMissing.` : '');

/**
 * 產生要輸出的提示（一行）。所有相依可注入，測試不必起程序。
 * @param {object} [o]
 * @param {number} [o.waitMs] autoStart 啟動後最多等多久確認管理 API 可用（hook 總時間需小於 hooks.json 的 timeout）
 * @returns {Promise<string>} 永遠回傳字串，不丟例外
 */
export async function sessionHint({ env = process.env, root = ROOT, load = loadDeps, spawnFn = spawn, waitMs = 8000, pollMs = 250, goneServices = defaultGoneServices } = {}) {
  try {
    const d = await load();
    const port = d.managementPort(env), paths = d.serverPaths(env);
    const st = await d.inspect({ port, file: paths.file, runtimeDir: paths.runtime, roots: [root] });
    if (st.unknown) return `devhub status unknown: port ${port} is not answering (it may be starting or busy). Retry shortly; do not start or restart it yourself.`;
    if (st.occupied) return `devhub unavailable: port ${port} is held by a non-devhub process. Report this to the user.`;
    if (st.running) {
      const upd = d.updateHint(st, { root, version: d.readVersion(root), hash: d.hashSource?.(root) });
      return `devhub is running. Use the devhub skill to run and test services. No devhub/node on PATH (e.g. only the Claude app installed)? CLI: ${cliForm(root)} <command>, or the MCP tools.${upd ? `（${upd}）` : ''}${goneHint(await goneServices(port, env))}`;
    }
    if (!d.readAutoStart(paths.config)) {
      return 'devhub is not running. If you need it, ask the user to run /devhub:start or `devhub server start` (or run it for them after they agree, with the MCP tool devhub_server start or ' + cliForm(root) + ' server start when devhub is not on PATH); do not start it on your own. To start it automatically at session start: `devhub server autostart on`.';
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
