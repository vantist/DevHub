// SessionStart hook：提示 devhub 有沒有在執行，stdout 會成為 session 的額外 context。
// 預設只提示；使用者開了 autoStart（devhub server autostart on）且 devhub 沒在執行時，才在背景啟動它。
// 任何失敗都只輸出提示、結束碼維持 0：hook 不可讓 agent session 出錯。
import path from 'node:path';
import { spawn } from 'node:child_process';
import { sanitizeEnv, SERVER_OWN } from '../cleanenv.mjs';
import { fileURLToPath } from 'node:url';
import { updateNotice } from '../pluginupdate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 動態 import：萬一 plugin 檔案不完整，載入失敗也能被 try/catch 接住
const loadDeps = () => import('../serverctl.mjs');

/**
 * 產生要輸出的提示（一行）。所有相依可注入，測試不必起程序。
 * @param {object} [o]
 * @param {number} [o.waitMs] autoStart 啟動後最多等多久確認管理 API 可用（hook 總時間需小於 hooks.json 的 timeout）
 * @returns {Promise<string>} 永遠回傳字串，不丟例外
 */
export async function sessionHint({ env = process.env, root = ROOT, load = loadDeps, spawnFn = spawn, waitMs = 8000, pollMs = 250 } = {}) {
  try {
    const d = await load();
    const port = d.managementPort(env), paths = d.serverPaths(env);
    const st = await d.inspect({ port, file: paths.file, runtimeDir: paths.runtime, roots: [root] });
    if (st.unknown) return `devhub 狀態無法確認：port ${port} 暫時沒有回應（可能剛啟動或忙碌）；請稍後再試，不要自行啟動或重啟。`;
    if (st.occupied) return `devhub 無法使用：port ${port} 被非 devhub 的程序占用；請回報使用者。`;
    if (st.running) {
      const upd = d.updateHint(st, { root, version: d.readVersion(root), hash: d.hashSource?.(root) });
      return `devhub 執行中：測試服務請用 devhub skill（重啟、claim、release）。${upd ? `（${upd}）` : ''}`;
    }
    if (!d.readAutoStart(paths.config)) {
      return 'devhub 未執行；需要時請詢問使用者，由使用者執行 /devhub:start 或 `devhub server start`（或經使用者允許再代為執行），不要自行啟動。要在 session 開始時自動啟動：`devhub server autostart on`。';
    }
    const child = spawnFn(process.execPath, [path.join(root, 'bin', 'devhub.mjs'), 'server', 'start', '--json'], { detached: true, stdio: 'ignore', windowsHide: true, env: sanitizeEnv(env, { passthrough: SERVER_OWN }) });
    child.on?.('error', () => {}); // 啟動失敗交給 server.log，不影響 session
    child.unref?.();
    const end = Date.now() + waitMs;
    while (Date.now() < end) {
      if ((await d.probe(port)).kind === 'devhub') return 'devhub 未執行，已依 autoStart 設定自動啟動，現在可用。';
      await sleep(pollMs);
    }
    return `devhub 未執行，已依 autoStart 設定在背景啟動中（首次可能要安裝依賴），稍後再用；失敗時看 ${paths.log}。`;
  } catch (e) {
    return `devhub 狀態未知（檢查失敗：${e?.message ?? e}）；需要時請詢問使用者，不要自行啟動。`;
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
