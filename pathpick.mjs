// 管理介面的路徑輔助：由 devhub 伺服器所在的本機開原生「選檔」對話框，以及在檔案管理員中顯示已知路徑。
// 瀏覽器的 <input type=file> 拿不到完整路徑，所以由伺服器代開；只回傳路徑，不讀檔案內容。外部程式一律可注入，方便測試。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { plat } from './platform.mjs';

/** 這台機器沒有可用的原生對話框（沒有桌面或缺 zenity／kdialog），呼叫端應退回手填。 */
export class DialogUnavailable extends Error {}

/** 使用者按取消。 */
const CANCELLED = Symbol('cancelled');

/** 最近一個存在的目錄（本身是目錄就回自己；找不到回家目錄）。 */
function nearestDir(p, home) {
  for (let d = p; ; d = path.dirname(d)) {
    try { if (fs.statSync(d).isDirectory()) return d; } catch { /* 不存在，往上找 */ }
    if (path.dirname(d) === d) return home;
  }
}

const defaultExec = (cmd, args, { env, timeout }) => new Promise((resolve, reject) => {
  execFile(cmd, args, { env, timeout, windowsHide: true, encoding: 'utf8', maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => (err ? reject(Object.assign(err, { stdout, stderr })) : resolve({ stdout, stderr })));
});

const WIN_SCRIPT = [
  '[Console]::OutputEncoding=[Text.Encoding]::UTF8',
  'Add-Type -AssemblyName System.Windows.Forms',
  '$o=New-Object System.Windows.Forms.Form;$o.TopMost=$true',
  '$d=New-Object System.Windows.Forms.SaveFileDialog',
  '$d.Title=$env:DEVHUB_PICK_TITLE;$d.InitialDirectory=$env:DEVHUB_PICK_DIR;$d.FileName=$env:DEVHUB_PICK_NAME;$d.OverwritePrompt=$false;$d.CheckFileExists=$false',
  "if($d.ShowDialog($o) -eq 'OK'){[Console]::Out.Write($d.FileName)}",
].join(';');

/**
 * 開「選擇檔案位置」對話框（可選既有檔案或輸入新檔名）。回傳選到的絕對路徑；使用者取消回 null。
 * @param {{start:string, title:string, home?:string, p?:object, exec?:Function, timeout?:number}} o start：預設位置（檔案或目錄）
 * @throws {DialogUnavailable} 沒有可用的對話框
 */
export async function pickFile({ start, title, home = os.homedir(), p = plat, exec = defaultExec, timeout = 5 * 60_000 }) {
  const dir = nearestDir(path.dirname(start), home), name = path.basename(start);
  const run = async (cmd, args, env) => {
    try { return (await exec(cmd, args, { env: { ...process.env, ...env }, timeout })).stdout; }
    catch (e) {
      if (e.code === 'ENOENT') throw new DialogUnavailable(`找不到 ${cmd}`);
      if (cmd === 'osascript' && /-128/.test(e.stderr || e.message)) return CANCELLED; // 使用者取消
      if (e.code === 1 && !(e.stderr || '').trim()) return CANCELLED; // zenity／kdialog 取消為 exit 1 且無輸出
      throw new DialogUnavailable(`${cmd} 無法開啟對話框：${(e.stderr || e.message).trim()}`);
    }
  };
  let out;
  if (p.isWin) out = await run('powershell.exe', ['-NoProfile', '-STA', '-Command', WIN_SCRIPT], { DEVHUB_PICK_TITLE: title, DEVHUB_PICK_DIR: dir, DEVHUB_PICK_NAME: name });
  else if (p.platform === 'darwin') {
    out = await run('osascript', ['-e', 'on run argv', '-e', 'set f to choose file name with prompt (item 1 of argv) default location (POSIX file (item 2 of argv)) default name (item 3 of argv)', '-e', 'return POSIX path of f', '-e', 'end run', title, dir, name], {});
  } else {
    try { out = await run('zenity', ['--file-selection', '--save', '--title', title, '--filename', path.join(dir, name)], {}); }
    catch (e) { if (!(e instanceof DialogUnavailable)) throw e; out = await run('kdialog', ['--title', title, '--getsavefilename', path.join(dir, name)], {}); }
  }
  if (out === CANCELLED) return null;
  const picked = out.replace(/^\uFEFF/, '').trim();
  return picked || null;
}

/**
 * 在檔案管理員顯示路徑：檔案存在就選取該檔（macOS open -R、Windows explorer /select,）；Linux 與不存在的路徑改開最近的既有目錄。
 * 呼叫端必須只傳已知路徑（設定中的 env 檔、憑證目錄），這裡不做白名單。不等待程序結束（explorer 正常也回非 0）。
 * @returns {Promise<{opened:string, selected:boolean}>}
 */
export function revealPath(target, { p = plat, spawnFn = spawn, home = os.homedir() } = {}) {
  let isFile = false;
  try { isFile = fs.statSync(target).isFile(); } catch { /* 尚不存在 */ }
  const dir = nearestDir(isFile ? path.dirname(target) : target, home);
  const select = isFile && (p.isWin || p.platform === 'darwin');
  const [cmd, args, opts] = p.isWin
    ? ['explorer.exe', [select ? `/select,"${target}"` : `"${dir}"`], { windowsVerbatimArguments: true }]
    : p.platform === 'darwin' ? ['open', select ? ['-R', target] : [dir], {}] : ['xdg-open', [dir], {}];
  return new Promise((resolve, reject) => {
    const child = spawnFn(cmd, args, { ...opts, detached: true, stdio: 'ignore', windowsHide: false });
    child.once('error', (e) => reject(e.code === 'ENOENT' ? new DialogUnavailable(`找不到 ${cmd}，無法開啟檔案管理員`) : e));
    child.once('spawn', () => { child.unref(); resolve({ opened: select ? target : dir, selected: select }); });
  });
}
