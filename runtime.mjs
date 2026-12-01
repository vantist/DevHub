// 執行期複本：devhub server start 不直接從 plugin／clone 目錄執行，而是先複製到設定目錄的 runtime/<version>-<短雜湊>/ 再啟動。
// 原因：伺服器執行中仍會從自己的根目錄讀檔（index.html、ui/tokens.css、前端 .mjs、icon、憑證更新時才載入的 acme-client），
// plugin 更新後舊版目錄會在 14 天後被 Claude Code 清除，clone 切分支也會換掉檔案；複本讓執行中的伺服器不受來源異動影響。零依賴。
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { plat } from './platform.mjs';

/** 複本資料夾名稱格式：<version>-<8 位十六進位雜湊>。清理只認這個格式，不碰其他東西。 */
export const RUNTIME_NAME = /^.+-[0-9a-f]{8}$/;
/**
 * 執行期複本的內容清單（單一來源）：相對於根目錄的檔案或目錄（目錄遞迴），不存在的略過，所以新舊目錄結構都適用。
 * 另外「根目錄所有 .mjs」也會收進來（根的 devhub.mjs 入口）。不含 node_modules，它另外處理。
 */
export const RUNTIME_PATHS = ['package.json', 'package-lock.json', 'src', 'config', 'ui', 'index.html', 'icon.svg', 'apple-touch-icon.png', 'services.example.json'];
/** 暫存複本資料夾的前綴；複製完成才改名成正式名稱。 */
const TMP_PREFIX = '.tmp-';
const STALE_TMP_MS = 60 * 60_000;

const sha = (buf) => createHash('sha256').update(buf).digest('hex');

function listDir(root, rel, out) {
  for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
    const r = path.posix.join(rel.split(path.sep).join('/'), e.name);
    if (e.isDirectory()) listDir(root, r, out); else if (e.isFile()) out.push(r);
  }
}

/** 來源根目錄中屬於執行期複本的檔案（相對路徑、POSIX 分隔、已排序）；不含 node_modules、test、docs、site、design-system、.git（範圍見 RUNTIME_PATHS）。 */
export function runtimeEntries(root) {
  const out = [];
  for (const e of fs.readdirSync(root, { withFileTypes: true })) if (e.isFile() && e.name.endsWith('.mjs')) out.push(e.name);
  for (const p of RUNTIME_PATHS) {
    let st; try { st = fs.statSync(path.join(root, p)); } catch { continue; }
    if (st.isDirectory()) listDir(root, p, out); else if (st.isFile()) out.push(p);
  }
  return out.sort();
}

/** 來源檔案內容的短雜湊（8 位）：路徑加內容；package-lock.json 在內，所以相依變動也會換複本。 */
export function hashSource(root) {
  const h = createHash('sha256');
  for (const rel of runtimeEntries(root)) h.update(`${rel}\0${sha(fs.readFileSync(path.join(root, ...rel.split('/'))))}\n`);
  return h.digest('hex').slice(0, 8);
}

export function readVersion(root) {
  try { return JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version; } catch { return 'unknown'; }
}

/** 設定目錄下的複本根資料夾。 */
export const runtimeDirOf = (configDir) => path.join(configDir, 'runtime');

/** 複本資料夾名稱 <version>-<雜湊> 中的雜湊；不符格式回傳 null。 */
export function runtimeHashOf(runtimeRoot) {
  const m = /-([0-9a-f]{8})$/.exec(path.basename(runtimeRoot || ''));
  return m ? m[1] : null;
}

const isComplete = (dir) => fs.existsSync(path.join(dir, 'devhub.mjs')) && fs.existsSync(path.join(dir, 'node_modules'));

/** 複製檔案（保留相對結構）。經 plat.longPath 處理 Windows 的長路徑；node_modules 內的 symlink 原樣保留。 */
function copyEntries(src, dest, entries, p) {
  for (const rel of entries) {
    const to = path.join(dest, ...rel.split('/'));
    fs.mkdirSync(p.longPath(path.dirname(to)), { recursive: true });
    fs.copyFileSync(p.longPath(path.join(src, ...rel.split('/'))), p.longPath(to));
  }
}

/**
 * 要複製的 node_modules 子目錄（相對於 node_modules）：依 package-lock.json 只取非 dev 的套件，與 `npm ci --omit=dev` 一致。
 * 來源的 node_modules 常含 lock 以外的開發工具（可達數百 MB、上萬檔案，複製要一分鐘以上）；lock 讀不到或沒有套件清單時回傳 null，呼叫端改複製整個目錄。
 */
export function prodModuleDirs(root) {
  let pk;
  try { pk = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8')).packages; } catch { return null; }
  if (!pk || typeof pk !== 'object') return null;
  const keys = Object.entries(pk).filter(([k, v]) => k.startsWith('node_modules/') && !v?.dev && !v?.link).map(([k]) => k.slice('node_modules/'.length)).sort();
  // 巢狀套件（a/node_modules/b）已含在 a 裡，不重複複製
  return keys.filter((k) => !keys.some((o) => o !== k && k.startsWith(`${o}/`)));
}

/** 原子改名：複製完成後才讓正式名稱出現。目標已被同時啟動的另一個 start 建好時，丟棄自己的暫存並沿用它。 */
function publish(tmp, target, p) {
  for (let i = 0; ; i++) {
    try { fs.renameSync(p.longPath(tmp), p.longPath(target)); return false; } catch (e) {
      if (isComplete(target)) { fs.rmSync(p.longPath(tmp), { recursive: true, force: true }); return true; }
      if (i >= 4 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e; // Windows 上防毒軟體可能短暫鎖住剛寫完的資料夾
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100 * (i + 1));
    }
  }
}

/**
 * 準備執行期複本：已存在（雜湊相同）直接沿用；否則複製到暫存資料夾、補齊 node_modules，再原子改名。
 * node_modules：來源有就複製；來源沒有就在複本內執行 install（預設由呼叫端提供 npm ci --omit=dev）。失敗不留下半成品。
 * @param {{root:string, runtimeDir:string, p?:object, install?:(dir:string, p:object)=>Promise<void>}} o
 * @returns {Promise<{runtimeRoot:string, name:string, version:string, hash:string, reused:boolean}>}
 */
export async function prepareRuntime({ root, runtimeDir, p = plat, install }) {
  const version = readVersion(root), hash = hashSource(root), name = `${version}-${hash}`, target = path.join(runtimeDir, name);
  if (isComplete(target)) {
    const now = new Date(); try { fs.utimesSync(target, now, now); } catch { /* 只影響「前一版」的排序 */ }
    return { runtimeRoot: target, name, version, hash, reused: true };
  }
  fs.mkdirSync(runtimeDir, { recursive: true, mode: 0o700 });
  const tmp = path.join(runtimeDir, `${TMP_PREFIX}${name}-${process.pid}-${randomBytes(3).toString('hex')}`);
  try {
    fs.mkdirSync(tmp, { recursive: true });
    copyEntries(root, tmp, runtimeEntries(root), p);
    const nm = path.join(root, 'node_modules');
    if (fs.existsSync(nm)) {
      const only = prodModuleDirs(root), opts = { recursive: true, verbatimSymlinks: true };
      if (!only) fs.cpSync(p.longPath(nm), p.longPath(path.join(tmp, 'node_modules')), opts);
      else {
        fs.mkdirSync(path.join(tmp, 'node_modules'), { recursive: true });
        for (const k of only) if (fs.existsSync(path.join(nm, k))) { fs.mkdirSync(p.longPath(path.dirname(path.join(tmp, 'node_modules', k))), { recursive: true }); fs.cpSync(p.longPath(path.join(nm, k)), p.longPath(path.join(tmp, 'node_modules', k)), opts); }
      }
    }
    else await install(tmp, p);
    if (!isComplete(tmp)) throw new Error(`複本不完整：${tmp}`);
    publish(tmp, target, p);
  } catch (e) {
    try { fs.rmSync(p.longPath(tmp), { recursive: true, force: true }); } catch { /* 下次清理會處理 */ }
    throw e;
  }
  return { runtimeRoot: target, name, version, hash, reused: false };
}

/**
 * 清理舊複本：保留 keep（目前使用中，含執行中伺服器的複本）與「前一版」（其餘中最近使用的一份），刪除更舊的；
 * 超過一小時的 .tmp- 殘留也刪。永不丟例外（刪不掉，例如 Windows 上被占用，列入 skipped）。
 * @returns {{removed:string[], kept:string[], skipped:string[]}}
 */
export function cleanupRuntimes({ runtimeDir, keep = [], p = plat, now = Date.now() }) {
  const res = { removed: [], kept: [], skipped: [] };
  let ents;
  try { ents = fs.readdirSync(runtimeDir, { withFileTypes: true }).filter((e) => e.isDirectory()); } catch { return res; }
  const rm = (name) => { try { fs.rmSync(p.longPath(path.join(runtimeDir, name)), { recursive: true, force: true }); res.removed.push(name); } catch { res.skipped.push(name); } };
  const isKept = (name) => keep.some((k) => k && p.samePath(path.join(runtimeDir, name), k));
  const versions = [];
  for (const e of ents) {
    const full = path.join(runtimeDir, e.name);
    let mtime = 0; try { mtime = fs.statSync(full).mtimeMs; } catch { /* 剛被刪 */ }
    if (e.name.startsWith(TMP_PREFIX)) { if (now - mtime > STALE_TMP_MS) rm(e.name); } else if (RUNTIME_NAME.test(e.name)) versions.push({ name: e.name, mtime });
  }
  versions.sort((a, b) => b.mtime - a.mtime);
  const rest = versions.filter((v) => !isKept(v.name));
  const previous = rest[0]?.name;
  for (const v of versions) { if (isKept(v.name) || v.name === previous) res.kept.push(v.name); else rm(v.name); }
  return res;
}
