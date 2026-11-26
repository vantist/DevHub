// 平台層：集中所有作業系統差異（port 監聽者、程序名稱、啟動／停止、路徑、檔案權限、綁定位址）。
// 其他模組只透過這裡呼叫，不直接用 lsof、ps、kill、taskkill、chmod。
// macOS／Linux 的行為與原本完全一致；Windows 分支可用 createPlatform({ platform: 'win32', ... }) 注入 mock 測試。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { protectedHolder as posixProtectedHolder } from './lib.mjs';

/** Windows 上受保護、絕不接管的系統程序（不分大小寫、不含 .exe）：System（PID 4，HTTP.sys）、svchost、IIS。 */
export const WIN_PROTECTED = ['System', 'svchost', 'w3wp', 'inetinfo'];

/** Windows 上可由 execFile 直接執行的 .exe；其餘（orca、glab 等 npm 安裝的 .cmd shim）要經 cmd.exe。 */
const WIN_EXE = new Set(['git', 'podman', 'docker', 'netstat', 'tasklist', 'taskkill', 'icacls', 'powershell', 'cmd', 'node', 'wsl']);
/** 經 cmd.exe 時不允許的字元（避免注入或 %VAR% 展開）。 */
const WIN_UNSAFE = /[%"^&|<>!\r\n]/;

/** 解析 `netstat -ano` 輸出中監聽指定 port 的 PID。不依賴「LISTENING」字樣（各語系翻譯不同），改以遠端位址 :0 判斷。 */
export function parseNetstatListeners(text, port) {
  const pids = new Set();
  for (const line of String(text).split(/\r?\n/)) {
    const f = line.trim().split(/\s+/);
    if (f.length < 5 || f[0].toUpperCase() !== 'TCP') continue;
    const [local, remote] = [f[1], f[2]];
    if (!/:0$/.test(remote) || local.slice(local.lastIndexOf(':') + 1) !== String(port)) continue;
    const pid = Number(f[f.length - 1]);
    if (Number.isInteger(pid) && pid >= 0) pids.add(pid);
  }
  return [...pids];
}

/** 解析 `tasklist /FO CSV /NH` 的第一列映像名稱（去掉 .exe）；沒有符合的程序回傳 ''。 */
export function parseTasklistName(text) {
  const m = /^"([^"]+)"/m.exec(String(text));
  return m ? m[1].replace(/\.exe$/i, '') : '';
}

/**
 * @param {object} [o] 全部可注入以便測試
 * @param {string} [o.platform]
 */
export function createPlatform({
  platform = process.platform, env = process.env, home = os.homedir(), execFile: ef = execFile, execFileSync: efs = execFileSync,
  spawn: sp = spawn, kill = process.kill.bind(process), stat = (p) => fs.statSync(p), warn = (m) => console.error(m),
  user = env.USERNAME || os.userInfo().username,
} = {}) {
  const isWin = platform === 'win32';
  const P = isWin ? path.win32 : path.posix;
  const warned = new Set();
  const warnOnce = (k, m) => { if (!warned.has(k)) { warned.add(k); warn(m); } };

  // ---------- 外部指令 ----------
  const q = (a) => (/\s/.test(a) ? `"${a}"` : a);
  /** Windows 上非 .exe 的指令（.cmd shim）要經 shell；回傳 execFile 用的 {file,args,shell}。POSIX 原樣。 */
  function cmdSpec(cmd, args) {
    if (!isWin) return { file: cmd, args };
    const base = P.basename(cmd).toLowerCase().replace(/\.exe$/, '');
    if (WIN_EXE.has(base) || /\.exe$/i.test(cmd)) return { file: cmd, args };
    const all = [cmd, ...args];
    if (all.some((a) => WIN_UNSAFE.test(a))) throw new Error(`參數含不允許的字元：${all.join(' ')}`);
    return { file: all.map(q).join(' '), args: [], shell: true };
  }

  /** 執行外部指令（一律設 timeout），失敗時丟出含 stderr 的錯誤。 */
  function run(cmd, args, { timeout = 15_000, cwd, env: e } = {}) {
    return new Promise((resolve, reject) => {
      let spec;
      try { spec = cmdSpec(cmd, args); } catch (err) { return reject(err); }
      ef(spec.file, spec.args, { timeout, cwd, env: e, maxBuffer: 16 * 1024 * 1024, windowsHide: true, ...(spec.shell ? { shell: true } : {}) }, (err, stdout, stderr) => {
        if (err) { err.message = `${cmd} ${args.join(' ')} 失敗：${(stderr || err.message).trim()}`; err.stdout = stdout; reject(err); } else resolve({ stdout, stderr });
      });
    });
  }

  // ---------- Port 監聽者與程序名稱 ----------
  /** port 的 TCP 監聽者 PID。POSIX 用 lsof；Windows 用 netstat（比 PowerShell 啟動快、每台 Windows 都有）。 */
  async function listenerPids(port) {
    if (isWin) return parseNetstatListeners((await run('netstat', ['-ano'], { timeout: 10_000 })).stdout, port);
    try {
      const { stdout } = await run('lsof', ['-ti', `tcp:${port}`, '-sTCP:LISTEN'], { timeout: 5000 });
      return stdout.split('\n').filter(Boolean).map(Number);
    } catch (e) {
      if (e.code === 1) return []; // lsof 查無結果
      throw e;
    }
  }

  /** PID 的程序名稱。POSIX 為 ps 的 comm（可能含路徑）；Windows 為映像名稱（無 .exe）。 */
  async function processName(pid) {
    if (isWin) return parseTasklistName((await run('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { timeout: 10_000 })).stdout) || (pid === 4 ? 'System' : '');
    return (await run('ps', ['-p', String(pid), '-o', 'comm='], { timeout: 5000 })).stdout.trim();
  }

  /** 受保護程序名稱（找不到回傳 null）。 */
  function protectedHolder(comms) {
    if (!isWin) return posixProtectedHolder(comms);
    for (const c of comms) {
      const n = P.basename(String(c)).replace(/\.exe$/i, '').toLowerCase();
      const hit = WIN_PROTECTED.find((w) => w.toLowerCase() === n);
      if (hit) return hit;
    }
    return null;
  }

  // ---------- 程序啟動與停止 ----------
  /** 啟動使用者的 shell 指令，stdout／stderr 寫入 fd。POSIX：/bin/sh + 獨立程序群組；Windows：cmd.exe /d /s /c，不用群組（以根 pid 配 taskkill /T 處理程序樹）。 */
  function spawnShell(cmd, { cwd, env: e, fd }) {
    const stdio = ['ignore', fd, fd];
    if (isWin) return sp(cmd, [], { cwd, env: e, shell: true, windowsHide: true, stdio });
    return sp('/bin/sh', ['-c', cmd], { cwd, env: e, detached: true, stdio });
  }

  const taskkill = (pid, force) => {
    try { efs('taskkill', ['/PID', String(pid), '/T', ...(force ? ['/F'] : [])], { timeout: 15_000, windowsHide: true, stdio: 'ignore' }); return true; } catch { return false; }
  };
  const posixKill = (target, sig) => { try { kill(target, sig); } catch { /* 已結束 */ } return true; };

  /**
   * 對受管服務的根程序（POSIX 為群組 leader）送停止訊號。sig = 'TERM'（優雅）或 'KILL'（強制）。
   * 回傳訊號是否送達：POSIX 恆為 true；Windows 的 `taskkill /T`（不加 /F）無法優雅結束沒有視窗的主控台程式，失敗回傳 false，
   * 呼叫端據此略過無意義的等待、直接強制停止。
   */
  const signalGroup = (pid, sig) => (isWin ? taskkill(pid, sig === 'KILL') : posixKill(-pid, sig === 'KILL' ? 'SIGKILL' : 'SIGTERM'));
  /** 對單一程序（外部佔用者）送停止訊號；Windows 同樣連子程序一起處理。 */
  const signalPid = (pid, sig) => (isWin ? taskkill(pid, sig === 'KILL') : posixKill(pid, sig === 'KILL' ? 'SIGKILL' : 'SIGTERM'));

  const pidAlive = (pid) => { try { kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
  /** 群組內是否還有存活程序（含 EPERM 視為存活）；Windows 沒有群組，只看根程序，子孫由 port 檢查補足。 */
  const groupAlive = (pgid) => { try { kill(isWin ? pgid : -pgid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

  /** 服務子程序環境：POSIX 把 ~/.local/bin 補進 PATH；Windows 不補，並以不分大小寫合併（Path／PATH）。 */
  function svcEnv(base, extra = {}) {
    if (!isWin) return { ...base, PATH: `${path.join(home, '.local/bin')}:${base.PATH}`, FORCE_COLOR: '0', ...extra };
    const out = { ...base, FORCE_COLOR: '0' };
    for (const [k, v] of Object.entries(extra)) {
      for (const ek of Object.keys(out)) if (ek.toLowerCase() === k.toLowerCase()) delete out[ek];
      out[k] = v;
    }
    return out;
  }

  // ---------- 路徑 ----------
  /** devhub 使用者設定目錄：POSIX ~/.config/devhub；Windows %APPDATA%\devhub。 */
  const configDir = () => (isWin ? P.join(env.APPDATA || P.join(home, 'AppData', 'Roaming'), 'devhub') : P.join(home, '.config/devhub'));
  /** 設定目錄內檔案的預設路徑（POSIX 保持 `~/` 寫法供顯示；Windows 為絕對路徑）。 */
  const userPath = (...p) => (isWin ? P.join(configDir(), ...p) : ['~/.config/devhub', ...p].join('/'));
  /** 展開開頭的 ~（Windows 也接受 ~\）。 */
  const expandHome = (p, h = home) => (p === '~' ? h : p.startsWith('~/') || (isWin && p.startsWith('~\\')) ? P.join(h, p.slice(2)) : p);
  /** 路徑比對用的鍵：Windows 正規化分隔符號並不分大小寫；POSIX 原樣。 */
  const pathKey = (p) => (isWin ? P.resolve(p).toLowerCase() : p);
  const samePath = (a, b) => pathKey(a) === pathKey(b);
  /** child 是否嚴格位於 parent 之下。 */
  function isUnder(child, parent) {
    const [c, pa] = [pathKey(child), pathKey(parent)];
    return c.startsWith(pa + P.sep) && c !== pa + P.sep;
  }
  /** git 回報的路徑（Windows 為 C:/a/b）轉成本機寫法。 */
  const nativePath = (p) => (isWin ? P.normalize(p) : p);

  // ---------- 檔案權限 ----------
  /** 相當於 chmod：POSIX 直接 chmod；Windows 對私密檔（mode 不含群組／其他權限）改用 icacls 限制為目前使用者，失敗只警告。 */
  function chmod(p, mode) {
    if (!isWin) return fs.chmodSync(p, mode);
    if (mode & 0o077) return; // 公開檔（例如憑證）維持預設
    try {
      const dir = stat(p).isDirectory();
      efs('icacls', [p, '/inheritance:r', '/grant:r', `${user}:${dir ? '(OI)(CI)F' : 'F'}`], { timeout: 15_000, windowsHide: true, stdio: 'ignore' });
    } catch (e) { warnOnce(`acl:${p}`, `警告：無法用 icacls 限制 ${p} 只有目前使用者可讀（${e.message}）；請自行確認該檔案的權限`); }
  }

  // ---------- 綁定 ----------
  /** Proxy 綁定位址：Windows 綁 127.0.0.1（不對外、不跳防火牆）；macOS 綁 127.0.0.1 會 EACCES，POSIX 維持綁全部介面（連線層另外過濾）。 */
  const bindHost = () => (isWin ? '127.0.0.1' : undefined);

  /** 綁定失敗的說明；holders 為占用者名稱（含 pid）清單。 */
  function bindError(port, e, holders = []) {
    const who = holders.join('、');
    if (e.code === 'EADDRINUSE') {
      if (isWin && protectedHolder(holders.map((h) => h.replace(/\(pid.*$/, ''))) || (isWin && /\(pid 4\)/.test(who))) {
        return `${port} 被 Windows 系統服務占用：${who}。通常是 HTTP.sys 或 IIS（W3SVC）。可以：① 以系統管理員執行 \`net stop w3svc\` 停止 IIS（或在「服務」停用 World Wide Web Publishing Service）；② 把 IIS 的網站繫結改到其他 port；③ 用 \`netsh http show servicestate\` 查是誰占用。devhub 不會自動停止 IIS。`;
      }
      return `${port} 已被占用${who ? `：${who}` : ''}（是否有其他反向代理，例如 Caddy、nginx，還在執行？）`;
    }
    const hint = e.code === 'EACCES' && platform === 'linux' ? `（沒有權限綁定此 port。可執行 \`sudo setcap cap_net_bind_service=+ep $(which node)\`，或 \`sudo sysctl net.ipv4.ip_unprivileged_port_start=80\`；也可改用 DEVHUB_HTTPS_PORT／DEVHUB_HTTP_PORT）` : e.code === 'EACCES' ? '（沒有權限綁定此 port）' : '';
    return `${port} 綁定失敗：${e.code || e.message}${hint}`;
  }

  return { platform, isWin, path: P, run, cmdSpec, listenerPids, processName, protectedHolder, spawnShell, signalGroup, signalPid, pidAlive, groupAlive, svcEnv, configDir, userPath, expandHome, pathKey, samePath, isUnder, nativePath, chmod, bindHost, bindError };
}

export const plat = createPlatform();
