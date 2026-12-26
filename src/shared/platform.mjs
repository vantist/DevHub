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

/** Windows OEM code page → TextDecoder 標籤（cmd.exe 與原生 .exe 的錯誤訊息用它輸出；Node 內建 ICU 支援這些標籤）。其餘退回 windows-1252。 */
const CP_LABELS = { 950: 'big5', 936: 'gbk', 932: 'shift_jis', 949: 'euc-kr', 866: 'ibm866', 874: 'windows-874', 1250: 'windows-1250', 1251: 'windows-1251', 1252: 'windows-1252' };
const U8 = new TextDecoder('utf-8', { fatal: true });
const U8LOOSE = new TextDecoder('utf-8');

/** b 是否為「未寫完的 UTF-8 多位元組字元前綴」：前導 0xC2..0xF4、其後皆 0x80..0xBF，且長度小於前導位元組預期的長度。 */
function utf8Prefix(b) {
  const n = b[0] >= 0xf0 && b[0] <= 0xf4 ? 4 : b[0] >= 0xe0 ? 3 : b[0] >= 0xc2 && b[0] < 0xe0 ? 2 : 0;
  return n > 0 && b[0] <= 0xf4 && b.length < n && b.subarray(1).every((x) => (x & 0xc0) === 0x80);
}

/** 是否為合法 UTF-8；head／tail 為 true 時容許該端的多位元組字元被切斷（Log 分段讀取會切在邊界）：頭端只略過 0x80..0xBF 的延續位元組，尾端只截掉確實是未寫完 UTF-8 前綴的位元組。 */
function utf8Ish(b, head, tail) {
  let s = 0;
  if (head) while (s < 3 && s < b.length && (b[s] & 0xc0) === 0x80) s++;
  try { U8.decode(b.subarray(s)); return true; } catch { /* 試截掉未寫完的結尾 */ }
  if (!tail) return false;
  for (let e = b.length - 1; e > s && e >= b.length - 3; e--) {
    if (!utf8Prefix(b.subarray(e))) continue;
    try { U8.decode(b.subarray(s, e)); return true; } catch { return false; }
  }
  return false;
}

/**
 * 外部指令／Log 的位元組轉文字。逐行判斷：合法 UTF-8 一律照 UTF-8（Node、git 等輸出不會被誤轉）；
 * 不合法的行才當作 legacy 編碼（Windows OEM code page，如繁中的 CP950＝Big5）解碼。POSIX 不做 legacy 回退（legacy 為 null）。
 * @param {Buffer|string} buf
 * @param {string|null} legacy TextDecoder 標籤
 * @param {boolean} [partial] buf 是檔案中任意切下的片段：頭尾的多位元組字元可能被切斷，該端不當作非法
 */
export function decodeOutput(buf, legacy = null, partial = false) {
  if (typeof buf === 'string') return buf;
  if (!legacy) return U8LOOSE.decode(buf);
  const parts = []; let i = 0;
  while (i < buf.length) {
    let j = buf.indexOf(0x0a, i); j = j < 0 ? buf.length : j + 1;
    const line = buf.subarray(i, j);
    parts.push(utf8Ish(line, partial && i === 0, partial && j === buf.length) ? U8LOOSE.decode(line) : new TextDecoder(legacy).decode(line));
    i = j;
  }
  return parts.join('');
}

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

/** 解析 `netstat -ano` 輸出中所有 TCP 監聽者：Map<port, pid[]>（判斷規則同 parseNetstatListeners，一次掃完全部 port）。 */
export function parseNetstatAll(text) {
  const out = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const f = line.trim().split(/\s+/);
    if (f.length < 5 || f[0].toUpperCase() !== 'TCP' || !/:0$/.test(f[2])) continue;
    const port = Number(f[1].slice(f[1].lastIndexOf(':') + 1)), pid = Number(f[f.length - 1]);
    if (!Number.isInteger(port) || !Number.isInteger(pid) || pid < 0) continue;
    const l = out.get(port) ?? []; if (!l.includes(pid)) l.push(pid); out.set(port, l);
  }
  return out;
}

/** 解析 `lsof -nP -iTCP -sTCP:LISTEN -F pn` 輸出（p＝pid 行、n＝位址行，如 `*:3000`、`127.0.0.1:80`、`[::1]:80`）：Map<port, pid[]>。 */
export function parseLsofListeners(text) {
  const out = new Map();
  let pid = null;
  for (const line of String(text).split('\n')) {
    if (line[0] === 'p') pid = Number(line.slice(1));
    else if (line[0] === 'n' && Number.isInteger(pid)) {
      const port = Number(line.slice(line.lastIndexOf(':') + 1));
      if (!Number.isInteger(port)) continue;
      const l = out.get(port) ?? []; if (!l.includes(pid)) l.push(pid); out.set(port, l);
    }
  }
  return out;
}

/** 解析 `tasklist /FO CSV /NH` 的第一列映像名稱（去掉 .exe）；沒有符合的程序回傳 ''。 */
export function parseTasklistName(text) {
  const m = /^"([^"]+)"/m.exec(String(text));
  return m ? m[1].replace(/\.exe$/i, '') : '';
}

/** processStart 與 verify 等待共用的逾時：查詢逾時就是「無法確認」，等待的一方不會比它早放行。 */
export const PROCESS_QUERY_TIMEOUT_MS = 10_000;

/**
 * 解析 Linux 的 /proc/<pid>/stat（starttime 是第 22 欄，開機後的 clock tick；comm 可含空白與括號，所以從最後一個 `)` 往後切）。
 * raw 帶 boot id，跨開機一定不同；ms 以 btime 加 starttime（假設 CLK_TCK = 100，Linux 上幾乎恆為此值）估算，只供舊狀態檔判斷。
 */
export function parseLinuxStat(stat, bootId, procStat = '') {
  const rest = String(stat).slice(String(stat).lastIndexOf(')') + 2).split(' ');
  const ticks = rest[19], boot = String(bootId).trim();
  if (!/^\d+$/.test(ticks) || !boot) return null;
  const btime = Number(/^btime (\d+)/m.exec(procStat)?.[1]);
  return { raw: `linux:${boot}:${ticks}`, ms: Number.isFinite(btime) ? btime * 1000 + Number(ticks) * 10 : NaN };
}

/** 解析 `ps -o lstart= -o uid= -o command=` 的一列（LC_ALL=C）：raw = `lstart|uid|完整指令列`，同一秒內重用 pid 通常指令列不同。 */
export function parsePsIdentity(line) {
  const m = /^(\w{3} \w{3}\s+\d+ \d\d:\d\d:\d\d \d{4})\s+(\d+)\s+(.+)$/.exec(String(line).trim());
  // 指令列讀不到時 ps 回 `(bash)` 這種括號名稱（macOS 在 exec 途中就會）：記下來之後一定對不上，當成查不到
  if (!m || !Date.parse(m[1]) || /^\([^)]*\)$/.test(m[3])) return null;
  return { raw: `${m[1]}|${m[2]}|${m[3]}`, ms: Date.parse(m[1]) };
}

/**
 * 非 Windows：把 /etc/paths、/etc/paths.d/* 裡缺少的目錄附加到 env.PATH 尾端（就地修改，既有順序與優先權不變）。
 * GUI 程式啟動的伺服器沒經過登入 shell 的 path_helper，否則找不到只登記在那裡的指令（例如官方 pkg 安裝的 podman）。
 */
export function appendSystemPaths(env = process.env, { platform = process.platform, etc = '/etc' } = {}) {
  if (platform === 'win32') return;
  const lines = (f) => { try { return fs.readFileSync(f, 'utf8').split('\n'); } catch { return []; } };
  let names = [];
  try { names = fs.readdirSync(path.join(etc, 'paths.d')).sort(); } catch { /* 沒有 paths.d */ }
  const have = env.PATH ? env.PATH.split(':') : ['/usr/bin', '/bin']; // 未設定時 spawn 會找這兩個預設目錄，附加後不可弄丟
  const add = [path.join(etc, 'paths'), ...names.map((n) => path.join(etc, 'paths.d', n))]
    .flatMap(lines).map((l) => l.trim()).filter((l) => l.startsWith('/') && !l.includes(':') && !have.includes(l)); // 相對路徑不可進 PATH
  if (add.length) env.PATH = [...have, ...new Set(add)].join(':');
}

/**
 * @param {object} [o] 全部可注入以便測試
 * @param {string} [o.platform]
 */
export function createPlatform({
  platform = process.platform, env = process.env, home = os.homedir(), execFile: ef = execFile, execFileSync: efs = execFileSync,
  spawn: sp = spawn, kill = process.kill.bind(process), stat = (p) => fs.statSync(p), warn = (m) => process.stderr.write(`${m}\n`),
  user = env.USERNAME || os.userInfo().username,
} = {}) {
  const isWin = platform === 'win32';
  const P = isWin ? path.win32 : path.posix;
  const warned = new Set();
  const warnOnce = (k, m) => { if (!warned.has(k)) { warned.add(k); warn(m); } };

  // ---------- 外部指令 ----------
  /** Windows OEM code page 對應的解碼標籤（chcp 只查一次；失敗退回 windows-1252）。POSIX 為 null。 */
  let legacyLabel;
  function legacy() {
    if (!isWin) return null;
    if (legacyLabel === undefined) {
      try { const cp = Number(/(\d+)\s*$/.exec(String(efs('cmd', ['/d', '/c', 'chcp'], { timeout: 5000, windowsHide: true, encoding: 'latin1' })).trim())?.[1]); legacyLabel = cp === 65001 ? null : (CP_LABELS[cp] ?? 'windows-1252'); }
      catch { legacyLabel = 'windows-1252'; }
    }
    return legacyLabel;
  }
  /** 位元組轉文字：UTF-8 優先，Windows 上非 UTF-8 的行依系統 code page 解碼。 */
  const decode = (buf, partial = false) => decodeOutput(buf, isWin && Buffer.isBuffer(buf) ? legacy() : null, partial);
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

  /** cmd.exe「不是內部或外部命令」的各語系訊息；只在經 shell 執行時用來補判 exit code 不是 9009 的情況。 */
  const NOT_FOUND_TEXT = /is not recognized as an internal or external command|不是內部或外部命令|不是内部或外部命令|内部コマンドまたは外部コマンド|내부 또는 외부 명령|n.est pas reconnu en tant que commande interne|wird nicht als interner oder externer Befehl|no se reconoce como un comando interno o externo/i;
  /** 執行外部指令（一律設 timeout），失敗時丟出含 stderr 的錯誤。 */
  function run(cmd, args, { timeout = 15_000, cwd, env: e } = {}) {
    return new Promise((resolve, reject) => {
      let spec;
      try { spec = cmdSpec(cmd, args); } catch (err) { return reject(err); }
      ef(spec.file, spec.args, { timeout, cwd, env: e, maxBuffer: 16 * 1024 * 1024, windowsHide: true, encoding: 'buffer', ...(spec.shell ? { shell: true } : {}) }, (err, stdoutB, stderrB) => {
        const stdout = decode(stdoutB ?? ''), stderr = decode(stderrB ?? '');
        if (!err) return resolve({ stdout, stderr });
        // 指令不存在：直接 execFile 為 ENOENT；經 cmd.exe 為 exit 9009，部分環境（cmd /c）只回 exit 1，所以再以 cmd 的訊息文字補判（訊息是系統語系的亂碼來源）。改用 devhub 自己的訊息，呼叫端可依 notFound 顯示多語系文字
        if (err.code === 'ENOENT' || err.code === 9009 || (spec.shell && NOT_FOUND_TEXT.test(stderr))) { err.notFound = true; err.message = `找不到 ${cmd} 指令，請確認已安裝並在 PATH 中`; } else err.message = `${cmd} ${args.join(' ')} 失敗：${(stderr || err.message).trim()}`;
        err.stdout = stdout; err.stderr = stderr; reject(err);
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

  /** 全部 TCP 監聽者一次查完（POSIX 一次 lsof、Windows 一次 netstat）：Map<port, pid[]>。狀態彙整用，不必逐 port 各跑一次。 */
  async function listenerMap() {
    if (isWin) return parseNetstatAll((await run('netstat', ['-ano'], { timeout: 10_000 })).stdout);
    try { return parseLsofListeners((await run('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pn'], { timeout: 10_000 })).stdout); }
    catch (e) { if (e.code === 1) return new Map(); throw e; } // lsof 查無結果（exit 1，可能同時有無害的 stderr 警告）
  }

  /** PID 的程序名稱。POSIX 為 ps 的 comm（可能含路徑）；Windows 為映像名稱（無 .exe）。 */
  async function processName(pid) {
    if (isWin) return parseTasklistName((await run('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { timeout: 10_000 })).stdout) || (pid === 4 ? 'System' : '');
    return (await run('ps', ['-p', String(pid), '-o', 'comm='], { timeout: 5000 })).stdout.trim();
  }

  /** PID 的完整命令列（POSIX 用 ps；Windows 不查，回傳空字串，只靠 server.json 的 pid 比對）。 */
  async function processCommand(pid) {
    if (isWin) return '';
    return (await run('ps', ['-p', String(pid), '-o', 'command='], { timeout: 5000 })).stdout.trim();
  }

  /**
   * PID 的程序身分，取自作業系統：`{ raw, ms }`（raw 是身分原值，ms 是換算成毫秒的啟動時間，只供舊狀態檔退回判斷用）；
   * 程序不存在、查不到或逾時（PROCESS_QUERY_TIMEOUT_MS）回傳 null，呼叫端要當成「無法確認」，不可當成同一個程序。
   * Linux 讀 /proc/<pid>/stat 的 starttime（10ms 單位）加 boot id；Windows 用 PowerShell 的 Get-Process StartTime（FileTime，100ns）；
   * 其他 POSIX（macOS）沒有比秒更細的欄位，用 ps 的 lstart 加 uid 與完整指令列組成。
   * 啟動服務時記下 raw，之後用同一個來源再查、比對 raw（見 restore.mjs 的 pidReused）。
   */
  async function processStart(pid) {
    try {
      if (isWin) {
        const script = `[Console]::Out.Write((Get-Process -Id ${Number(pid)} -ErrorAction Stop).StartTime.ToFileTimeUtc())`;
        const { stdout } = await run('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { timeout: PROCESS_QUERY_TIMEOUT_MS });
        const raw = stdout.trim(), ms = Number(raw) / 10_000 - 11_644_473_600_000;
        return /^\d+$/.test(raw) ? { raw, ms } : null;
      }
      if (platform === 'linux') {
        try {
          const id = parseLinuxStat(fs.readFileSync(`/proc/${Number(pid)}/stat`, 'utf8'), fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8'), fs.readFileSync('/proc/stat', 'utf8'));
          if (id) return id;
        } catch { /* 沒有 /proc（容器或精簡環境）：改用 ps */ }
      }
      // exec 只佔一瞬間，稍等重查就拿得到指令列
      for (let attempt = 0; ; attempt++) {
        const line = (await run('ps', ['-p', String(pid), '-o', 'lstart=', '-o', 'uid=', '-o', 'command='], { timeout: PROCESS_QUERY_TIMEOUT_MS, env: { ...env, LC_ALL: 'C' } })).stdout.trim();
        const id = parsePsIdentity(line);
        if (id || attempt >= 4) return id;
        await new Promise((r) => setTimeout(r, 20));
      }
    } catch { return null; }
  }

  /** PID 的工作目錄（POSIX 用 lsof；Windows 沒有不需額外權限的查法，回傳空字串）。只用於顯示外部佔用者在哪個目錄啟動。 */
  async function processCwd(pid) {
    if (isWin) return '';
    const { stdout } = await run('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'], { timeout: 5000 });
    return stdout.split('\n').find((l) => l.startsWith('n'))?.slice(1) ?? '';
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
  /** 啟動使用者的 shell 指令，stdout／stderr 寫入 fd。POSIX：/bin/sh + 獨立程序群組；Windows：cmd.exe /d /s /c，detached 但沒有程序群組（以根 pid 配 taskkill /T 處理程序樹）。 */
  function spawnShell(cmd, { cwd, env: e, fd }) {
    const stdio = ['ignore', fd, fd];
    // Windows 也要 detached：不與 devhub 共用主控台。否則 devhub 被結束（例如 server restart）時 cmd.exe 會跟著消失，留下沒人管的孫程序，重啟後就接管不到
    if (isWin) return sp(cmd, [], { cwd, env: e, shell: true, detached: true, windowsHide: true, stdio });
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

  /** 只對單一程序送停止訊號（Windows 不加 /T）：停 devhub 本身時不可連帶結束它啟動的服務程序（Windows 沒有程序群組）。 */
  const signalProcess = (pid, sig) => {
    if (!isWin) return posixKill(pid, sig === 'KILL' ? 'SIGKILL' : 'SIGTERM');
    try { efs('taskkill', ['/PID', String(pid), ...(sig === 'KILL' ? ['/F'] : [])], { timeout: 15_000, windowsHide: true, stdio: 'ignore' }); return true; } catch { return false; }
  };

  /**
   * 啟動「不隨 agent session 結束」的背景程序（僅 Windows 用，POSIX 的 detached spawn 已脫離 session）。
   * Windows 的子程序預設留在父程序的 Job Object 內，agent 以 kill-on-job-close 結束 session 時會一起被殺；
   * Node 的 detached 只設 DETACHED_PROCESS／新程序群組，是否脫離 job 取決於 job 是否允許 breakaway，不可靠。
   * 改由 WMI（Win32_Process.Create）建立：新程序的父程序是 WmiPrvSE 服務，不在呼叫者的 job 內。
   * wmic 已在新版 Windows 移除，故用 PowerShell 的 Invoke-CimMethod。WMI 建立的程序不繼承呼叫者的環境變數，
   * 所以改經 cmd.exe 在命令列內 set；輸出以 >> 附加到 logFile。參數含 cmd 特殊字元時丟錯，由呼叫端退回 detached spawn。
   * @returns {Promise<{pid:number}>} pid 是 cmd.exe 的（node 是它的子程序）；以管理 API 回報的 pid 為準。
   */
  async function launchBreakaway({ node, args, cwd, env: e, logFile }) {
    const all = [node, ...args, cwd, logFile, ...Object.entries(e).flat()];
    if (all.some((a) => WIN_UNSAFE.test(String(a)))) throw new Error('參數含 cmd.exe 不允許的字元');
    const sets = Object.entries(e).map(([k, v]) => `set "${k}=${v}"`).join('&& ');
    const cmdline = `cmd.exe /d /s /c "${sets}&& "${node}" ${args.map((a) => `"${a}"`).join(' ')} >> "${logFile}" 2>&1"`;
    if (cmdline.length > 8000) throw new Error('命令列超過 cmd.exe 長度上限（環境變數太長）');
    const q1 = (s) => s.replace(/'/g, "''");
    const script = `$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = '${q1(cmdline)}'; CurrentDirectory = '${q1(cwd)}' }; if ($r.ReturnValue -ne 0) { Write-Error "Win32_Process.Create 回傳 $($r.ReturnValue)"; exit 1 }; [Console]::Out.Write($r.ProcessId)`;
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    const { stdout } = await run('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { timeout: 30_000 });
    const pid = Number(String(stdout).trim());
    if (!Number.isInteger(pid) || pid <= 0) throw new Error(`Win32_Process.Create 沒有回傳 pid：${stdout}`);
    return { pid };
  }

  const pidAlive = (pid) => { try { kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
  /** 群組內是否還有存活程序（含 EPERM 視為存活）；Windows 沒有群組，只看根程序，子孫由 port 檢查補足。 */
  const groupAlive = (pgid) => { try { kill(isWin ? pgid : -pgid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

  /** 服務子程序環境：POSIX 把 ~/.local/bin 補進 PATH；Windows 不補，並以不分大小寫合併（Path／PATH）。 */
  function svcEnv(base, extra = {}) {
    if (!isWin) return { ...base, PATH: `${P.join(home, '.local/bin')}:${base.PATH}`, FORCE_COLOR: '0', ...extra };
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
  /** 超過 MAX_PATH（260）的 Windows 路徑要加 \\?\ 前綴（UNC 為 \\?\UNC\）才能存取；POSIX 與短路徑原樣。 */
  const longPath = (p) => {
    if (!isWin || p.startsWith('\\\\?\\')) return p;
    const abs = P.resolve(p);
    if (abs.length < 240) return abs;
    return abs.startsWith('\\\\') ? `\\\\?\\UNC\\${abs.slice(2)}` : `\\\\?\\${abs}`;
  };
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

  /**
   * 開啟本機的 Docker 引擎（不等它就緒）；回傳開啟的應用程式名稱，開不了回傳 null。
   * DOCKER_HOST 指向遠端時不動作：開本機的 app 幫不上忙。
   */
  async function startDocker(e = env) {
    if (/^(tcp|ssh):/.test(e.DOCKER_HOST ?? '')) return null;
    let tries;
    if (platform === 'darwin') {
      const context = await run('docker', ['context', 'show'], { env: e, timeout: 5000 }).then((r) => String(r.stdout), () => '');
      tries = [['OrbStack', 'open', ['-g', '-a', 'OrbStack']], ['Docker Desktop', 'open', ['-g', '-a', 'Docker']]];
      if (context.includes('desktop')) tries.reverse(); // 兩個都裝時開目前 context 用的那個
    } else if (isWin) tries = [['Docker Desktop', 'docker', ['desktop', 'start', '--detach']]];
    else tries = [['Docker Desktop', 'systemctl', ['--user', 'start', 'docker-desktop']]]; // 系統層的 dockerd 需要 sudo，不代為啟動
    for (const [name, cmd, args] of tries) {
      if (await run(cmd, args, { env: e, timeout: 30_000 }).then(() => true, () => false)) return name;
    }
    return null;
  }

  return { platform, isWin, decode, startDocker, path: P, run, cmdSpec, listenerPids, listenerMap, processName, processCommand, processCwd, processStart, protectedHolder, spawnShell, signalGroup, signalPid, signalProcess, pidAlive, groupAlive, svcEnv, configDir, userPath, expandHome, pathKey, samePath, isUnder, nativePath, longPath, launchBreakaway, chmod, bindHost, bindError };
}

export const plat = createPlatform();
