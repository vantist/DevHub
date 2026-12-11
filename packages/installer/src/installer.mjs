// devhub 一鍵安裝器：偵測本機的 claude／codex／agy／orca CLI，代跑各自官方的 plugin 安裝、更新、移除指令。
// 只 spawn 下面寫死的指令（參數固定，不吃使用者輸入），不讀寫任何 agent 設定檔；零依賴，只用 Node 內建模組。
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const REPO = 'vantist/DevHub';
const REPO_URL = 'https://github.com/vantist/DevHub';
const PLUGIN_ID = 'devhub@devhub';
const MARKETPLACE = 'devhub';
const ORCA_PLUGIN_KEY = 'vantist.devhub';
/** Orca CLI 用這個 exit code 表示要使用者核准權限。 */
const ORCA_NEEDS_APPROVAL = 3;

/** 這個平台上要找的指令名稱。 */
const cliName = (g, platform) => (platform === 'linux' && g.linuxCli) || g.cli;

/**
 * 支援的 agent，依此順序執行；flag 是 `--<flag>`，cli 是 PATH 上要找的指令名稱。
 * optIn：沒有指定任何 flag 時不處理（Orca plugin 要使用者另外核准）。linuxCli：Linux 上的 `orca` 是 GNOME 螢幕閱讀器。
 */
export const AGENTS = [
  { id: 'claude', name: 'Claude Code', cli: 'claude' },
  { id: 'codex', name: 'Codex', cli: 'codex' },
  { id: 'agy', name: 'Antigravity', cli: 'agy' },
  { id: 'orca', name: 'Orca', cli: 'orca', linuxCli: 'orca-ide', optIn: true },
];

export const ACTIONS = ['install', 'update', 'uninstall'];

/** 各 agent 官方文件的指令（與 docs/agents.md「安裝成 agent plugin」的表格一致）；每個元素是一個 argv，不含 CLI 本身。 */
const COMMANDS = {
  claude: {
    install: [['plugin', 'marketplace', 'add', REPO], ['plugin', 'install', PLUGIN_ID]],
    update: [['plugin', 'marketplace', 'update', MARKETPLACE], ['plugin', 'update', PLUGIN_ID]],
    uninstall: [['plugin', 'uninstall', PLUGIN_ID], ['plugin', 'marketplace', 'remove', MARKETPLACE]],
  },
  codex: {
    install: [['plugin', 'marketplace', 'add', REPO], ['plugin', 'add', PLUGIN_ID]],
    update: [['plugin', 'marketplace', 'upgrade', MARKETPLACE], ['plugin', 'add', PLUGIN_ID]],
    uninstall: [['plugin', 'remove', PLUGIN_ID], ['plugin', 'marketplace', 'remove', MARKETPLACE]],
  },
  agy: {
    install: [['plugin', 'install', REPO_URL]],
    update: [['plugin', 'install', REPO_URL]], // Antigravity 沒有 update，重新安裝即更新
    uninstall: [['plugin', 'uninstall', 'devhub']],
  },
  orca: {
    install: [['plugin', 'install', REPO]],
    update: [['plugin', 'update', ORCA_PLUGIN_KEY]],
    uninstall: [['plugin', 'uninstall', ORCA_PLUGIN_KEY]],
  },
};

/** 某 agent 某動作要執行的 argv 清單（不含 CLI）。 */
export function commandsFor(id, action) {
  const c = COMMANDS[id]?.[action];
  if (!c) throw new Error(`unknown agent or action: ${id} ${action}`);
  return c.map((a) => [...a]);
}

/** 給人看的指令字串。 */
export const label = (cli, args) => [cli, ...args].join(' ');

/** 在 PATH 找 CLI 的絕對路徑（Windows 依序試 .exe、.cmd、.bat）；找不到回傳 null。 */
export function findCli(name, { env = process.env, platform = process.platform } = {}) {
  const win = platform === 'win32';
  const key = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
  const names = win ? [`${name}.exe`, `${name}.cmd`, `${name}.bat`] : [name];
  for (const dir of String(env[key] ?? '').split(path.delimiter).filter(Boolean)) {
    for (const n of names) {
      const f = path.join(dir, n);
      try { if (fs.statSync(f).isFile()) return f; } catch { /* 不存在，試下一個 */ }
    }
  }
  return null;
}

/** 解析命令列；錯誤丟出 Error（呼叫端印出並以 exit 2 結束）。 */
export function parseArgs(argv) {
  const o = { action: null, agents: [], dryRun: false, help: false };
  for (const a of argv) {
    if (a === '-h' || a === '--help') o.help = true;
    else if (a === '--dry-run' || a === '-n') o.dryRun = true;
    else if (a.startsWith('--') && AGENTS.some((g) => g.id === a.slice(2))) { if (!o.agents.includes(a.slice(2))) o.agents.push(a.slice(2)); }
    else if (!a.startsWith('-') && !o.action && ACTIONS.includes(a)) o.action = a;
    else throw new Error(`unknown argument: ${a}`);
  }
  if (!o.action && !o.help) o.action = 'install';
  return o;
}

/**
 * 依偵測結果規劃要執行的步驟。
 * @returns {{id:string, name:string, cli:string|null, requested:boolean, steps:string[][]}[]}
 *   agents 為空時涵蓋 optIn 以外的 agent（沒偵測到的 cli 為 null，執行時略過）；有指定時只含指定的。
 */
export function plan({ action, agents = [], env = process.env, platform = process.platform }) {
  return AGENTS.filter((g) => (agents.length ? agents.includes(g.id) : !g.optIn)).map((g) => ({
    id: g.id, name: g.name, requested: agents.length > 0,
    cli: findCli(cliName(g, platform), { env, platform }),
    steps: commandsFor(g.id, action),
  }));
}

/** Windows 的 .cmd／.bat 必須經 cmd.exe；參數都是上面寫死的常數，這裡再擋一次 cmd.exe 特殊字元以防日後誤加。 */
export function spawnSpec(cli, args, platform = process.platform) {
  if (platform === 'win32' && /\.(cmd|bat)$/i.test(cli)) {
    const all = [cli, ...args];
    if (all.some((a) => /[%"^&|<>!\r\n]/.test(a))) throw new Error(`refusing to run argument with shell metacharacters: ${all.join(' ')}`);
    return { cmd: all.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' '), args: [], shell: true };
  }
  return { cmd: cli, args, shell: false };
}

/** 執行一個指令，輸出直接接到目前終端；回傳 exit code（啟動失敗回傳 null）。 */
function runStep(cli, args, { spawnFn = spawn, platform = process.platform } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      const s = spawnSpec(cli, args, platform);
      child = spawnFn(s.cmd, s.args, { stdio: 'inherit', shell: s.shell, windowsHide: true });
    } catch (e) { console.error(e.message); return resolve(null); } // 例如 Windows PATH 目錄含 cmd.exe 特殊字元：算這個 agent 失敗，不中斷其他 agent
    child.on('error', () => resolve(null));
    child.on('close', (code) => resolve(code));
  });
}

const HELP = `Usage: npx @vantist/devhub [install|update|uninstall] [--claude] [--codex] [--agy] [--orca] [--dry-run]

Installs, updates or removes the devhub plugin by running each agent's own CLI:
  Claude Code  claude plugin marketplace add ${REPO} && claude plugin install ${PLUGIN_ID}
  Codex        codex plugin marketplace add ${REPO} && codex plugin add ${PLUGIN_ID}
  Antigravity  agy plugin install ${REPO_URL}
  Orca         orca plugin install ${REPO}   (only with --orca; orca-ide on Linux)

Without a flag it acts on every claude/codex/agy CLI found on PATH.
No agent config file is edited; --dry-run prints the commands without running them.
Docs: https://devhub.vantist.dev/docs/getting-started/`;

/**
 * 主程式；回傳 exit code（0 成功，1 有失敗或沒有可執行的 agent，2 參數錯誤）。
 * @param {string[]} argv
 * @param {{env?:object, platform?:string, spawnFn?:Function, log?:(s:string)=>void}} [o]
 */
export async function main(argv, { env = process.env, platform = process.platform, spawnFn = spawn, log = console.log } = {}) {
  let o;
  try { o = parseArgs(argv); } catch (e) { log(`${e.message}\n\n${HELP}`); return 2; }
  if (o.help) { log(HELP); return 0; }
  const items = plan({ action: o.action, agents: o.agents, env, platform });
  let failed = false, ran = 0;
  for (const it of items) {
    if (!it.cli) {
      log(`- ${it.name}: \`${cliName(AGENTS.find((g) => g.id === it.id), platform)}\` not found on PATH, skipped`);
      if (it.requested) failed = true;
      continue;
    }
    ran++;
    log(`\n== ${it.name} (${it.cli})`);
    for (const args of it.steps) {
      log(`$ ${label(path.basename(it.cli).replace(/\.(exe|cmd|bat)$/i, ''), args)}`);
      if (o.dryRun) continue;
      const code = await runStep(it.cli, args, { spawnFn, platform });
      if (it.id === 'orca' && code === ORCA_NEEDS_APPROVAL) { log('! Orca needs your approval: review the permissions above, then run the --approve command Orca printed'); failed = true; break; }
      if (code !== 0) { log(`! ${it.name}: command failed (exit ${code ?? 'spawn error'}); remaining steps for this agent skipped`); failed = true; break; }
    }
  }
  if (!ran) {
    log(`\nNo agent CLI found (claude, codex, agy). Install one first, or see https://devhub.vantist.dev/docs/getting-started/`);
    return 1;
  }
  if (!o.dryRun && !failed && o.action !== 'uninstall') {
    log(items.every((it) => it.id === 'orca') ? '\nDone. Click devhub in the Orca status bar to start it and open its page'
      : '\nDone. Open a new agent session and ask it to start devhub (Claude Code: /devhub:start), then open http://127.0.0.1:4999');
  }
  return failed ? 1 : 0;
}
