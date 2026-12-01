// 管理介面的路徑輔助：由 devhub 伺服器所在的本機開原生「選檔」對話框，以及在檔案管理員中顯示已知路徑。
// 瀏覽器的 <input type=file> 拿不到完整路徑，所以由伺服器代開；只回傳路徑，不讀檔案內容。外部程式一律可注入，方便測試。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { plat } from '../shared/platform.mjs';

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

const WIN_FOLDER_SCRIPT = [
  '[Console]::OutputEncoding=[Text.Encoding]::UTF8',
  'Add-Type -AssemblyName System.Windows.Forms',
  '$o=New-Object System.Windows.Forms.Form;$o.TopMost=$true',
  '$d=New-Object System.Windows.Forms.FolderBrowserDialog',
  '$d.Description=$env:DEVHUB_PICK_TITLE;$d.SelectedPath=$env:DEVHUB_PICK_DIR;$d.ShowNewFolderButton=$false',
  "if($d.ShowDialog($o) -eq 'OK'){[Console]::Out.Write($d.SelectedPath)}",
].join(';');

const WIN_SCRIPT = [
  '[Console]::OutputEncoding=[Text.Encoding]::UTF8',
  'Add-Type -AssemblyName System.Windows.Forms',
  '$o=New-Object System.Windows.Forms.Form;$o.TopMost=$true',
  '$d=New-Object System.Windows.Forms.SaveFileDialog',
  '$d.Title=$env:DEVHUB_PICK_TITLE;$d.InitialDirectory=$env:DEVHUB_PICK_DIR;$d.FileName=$env:DEVHUB_PICK_NAME;$d.OverwritePrompt=$false;$d.CheckFileExists=$false',
  "if($d.ShowDialog($o) -eq 'OK'){[Console]::Out.Write($d.FileName)}",
].join(';');

/** 執行對話框程式並區分：取消（CANCELLED）、找不到或無法開啟（DialogUnavailable）。 */
const runDialog = (exec, timeout) => async (cmd, args, env) => {
  try { return (await exec(cmd, args, { env: { ...process.env, ...env }, timeout })).stdout; }
  catch (e) {
    if (e.code === 'ENOENT') throw new DialogUnavailable(`找不到 ${cmd}`);
    if (cmd === 'osascript' && /-128/.test(e.stderr || e.message)) return CANCELLED; // 使用者取消
    if (e.code === 1 && !(e.stderr || '').trim()) return CANCELLED; // zenity／kdialog 取消為 exit 1 且無輸出
    throw new DialogUnavailable(`${cmd} 無法開啟對話框：${(e.stderr || e.message).trim()}`);
  }
};
const cleanPicked = (out) => (out === CANCELLED ? null : out.replace(/^\uFEFF/, '').trim() || null);

/**
 * 開「選擇檔案位置」對話框（可選既有檔案或輸入新檔名）。回傳選到的絕對路徑；使用者取消回 null。
 * @param {{start:string, title:string, home?:string, p?:object, exec?:Function, timeout?:number}} o start：預設位置（檔案或目錄；以路徑分隔符結尾視為目錄）
 * @throws {DialogUnavailable} 沒有可用的對話框
 */
export async function pickFile({ start, title, home = os.homedir(), p = plat, exec = defaultExec, timeout = 5 * 60_000 }) {
  let asDir = /[\\/]$/.test(start);
  if (!asDir) { try { asDir = fs.statSync(start).isDirectory(); } catch { /* 不存在：當成檔案路徑 */ } } // 既有目錄（例如家目錄）當起始目錄，不把目錄名稱當預設檔名
  const dir = nearestDir(asDir ? start : path.dirname(start), home), name = asDir ? '' : path.basename(start);
  const initial = name ? path.join(dir, name) : dir.replace(/[\\/]+$/, '') + path.sep, run = runDialog(exec, timeout);
  let out;
  if (p.isWin) out = await run('powershell.exe', ['-NoProfile', '-STA', '-Command', WIN_SCRIPT], { DEVHUB_PICK_TITLE: title, DEVHUB_PICK_DIR: dir, DEVHUB_PICK_NAME: name });
  else if (p.platform === 'darwin') {
    out = await run('osascript', ['-e', 'on run argv', '-e', 'set f to choose file name with prompt (item 1 of argv) default location (POSIX file (item 2 of argv)) default name (item 3 of argv)', '-e', 'return POSIX path of f', '-e', 'end run', title, dir, name], {});
  } else {
    try { out = await run('zenity', ['--file-selection', '--save', '--title', title, '--filename', initial], {}); }
    catch (e) { if (!(e instanceof DialogUnavailable)) throw e; out = await run('kdialog', ['--title', title, '--getsavefilename', initial], {}); }
  }
  return cleanPicked(out);
}

/**
 * 開「選擇資料夾」對話框，起始於 start 最近的既有目錄。回傳絕對路徑（macOS 結尾可能帶 /，已去除）；取消回 null。
 * @throws {DialogUnavailable} 沒有可用的對話框
 */
export async function pickFolder({ start, title, home = os.homedir(), p = plat, exec = defaultExec, timeout = 5 * 60_000 }) {
  const dir = nearestDir(start, home), run = runDialog(exec, timeout);
  let out;
  if (p.isWin) out = await run('powershell.exe', ['-NoProfile', '-STA', '-Command', WIN_FOLDER_SCRIPT], { DEVHUB_PICK_TITLE: title, DEVHUB_PICK_DIR: dir });
  else if (p.platform === 'darwin') {
    out = await run('osascript', ['-e', 'on run argv', '-e', 'set f to choose folder with prompt (item 1 of argv) default location (POSIX file (item 2 of argv))', '-e', 'return POSIX path of f', '-e', 'end run', title, dir], {});
  } else {
    try { out = await run('zenity', ['--file-selection', '--directory', '--title', title, '--filename', dir + path.sep], {}); }
    catch (e) { if (!(e instanceof DialogUnavailable)) throw e; out = await run('kdialog', ['--title', title, '--getexistingdirectory', dir + path.sep], {}); }
  }
  return cleanPicked(out)?.replace(/(?<=.)[\\/]+$/, '') ?? null; // 去掉結尾分隔符，但保留根目錄本身
}

/** 選到專案外時丟出。 */
export class OutsideRoot extends Error {}

/**
 * 把選到的絕對路徑轉成相對 root 的正斜線路徑（root 本身為 ''）；不在 root 底下丟 OutsideRoot。
 * root 可能以 symlink 別名或真實路徑出現（macOS /var → /private/var），兩種寫法都算在內；root 之內的 symlink 照字面路徑處理，不追到目標。
 * 路徑尚未存在（例如輸入的新檔名）時以最近的既有上層目錄解析 symlink。
 */
export function relInside(root, picked) {
  const inside = (r) => r === '' || (!r.startsWith('..') && !path.isAbsolute(r));
  const real = (q) => { const rest = []; let d = q; for (; ;) { try { return path.join(fs.realpathSync(d), ...rest); } catch { const up = path.dirname(d); if (up === d) return q; rest.unshift(path.basename(d)); d = up; } } };
  const lexical = path.relative(root, picked), resolved = path.relative(real(root), real(picked));
  const rel = inside(lexical) ? lexical : inside(resolved) ? resolved : null;
  if (rel === null) throw new OutsideRoot(picked);
  return rel.split(path.sep).join('/');
}

/** 轉成欄位要存的字串：base（服務 cwd，相對 root）有給時，在 base 底下就相對 base，其餘用 `/` 開頭表示相對 root；沒給 base 就是相對 root。 */
export function toFieldPath(rel, base = '') {
  const b = base.replace(/^\.?\/+|\/+$/g, '');
  if (!b) return rel;
  if (rel === b) return '.';
  return rel.startsWith(`${b}/`) ? rel.slice(b.length + 1) : `/${rel}`;
}

/**
 * 專案內選路徑：對話框起始於 root（current 是專案內的既有路徑就從它開始），選完轉成欄位值。
 * @param {{root:string|null, mode:'file'|'dir', current?:string, base?:string, title?:string, pick?:object}} o
 *   root 為 null＝沒有專案可依據，起始於 current 的既有目錄（否則家目錄）並回傳絕對路徑。base：服務 cwd（相對 root）；給了就轉成相對 base（base 之外用 `/` 開頭＝相對 root），不給就相對 root。pick：傳給對話框函式的選項（測試注入 exec／p）。
 * @returns {Promise<{cancelled:true}|{path:string}>}
 * @throws {OutsideRoot} 選到 root 之外（message 為選到的路徑） @throws {DialogUnavailable}
 */
export async function pickInRoot({ root, mode, current = '', base = '', title = mode === 'dir' ? 'Select folder' : 'Select file', pick = {} }) {
  const cur = current.trim().replace(/\?$/, '');
  if (root === null) { // 絕對路徑欄位：不限制範圍，只回傳選到的路徑
    const start = cur && path.isAbsolute(cur) ? cur : os.homedir();
    const picked = mode === 'dir' ? await pickFolder({ start, title, ...pick }) : await pickFile({ start: path.join(nearestDir(start, os.homedir()), path.sep), title, ...pick });
    return picked ? { path: picked } : { cancelled: true };
  }
  let start = root;
  if (cur && !cur.split(/[\\/]/).includes('..')) { // 現值只用來決定起點，不會被讀取；含 .. 或跑到專案外就用根目錄
    const guess = path.resolve(root, cur.startsWith('/') ? '' : base, cur.replace(/^\/+/, ''));
    try { relInside(root, guess); start = guess; } catch { /* 專案外：用根目錄 */ }
  }
  const picked = mode === 'dir' ? await pickFolder({ start, title, ...pick }) : await pickFile({ start: path.join(nearestDir(start, root), path.sep), title, ...pick });
  if (!picked) return { cancelled: true };
  let rel;
  try { rel = relInside(root, picked); } catch (e) { throw e instanceof OutsideRoot ? new OutsideRoot(picked) : e; }
  return { path: toFieldPath(rel, base) };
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
