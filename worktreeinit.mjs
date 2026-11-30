// 新 worktree 自動初始化（零依賴；git、檔案系統、安裝指令皆可注入以便測試）：
// 1. 設定檔複製：從主 checkout 把「git 忽略、且列在清單」的檔案複製到 worktree（不覆蓋、不逃出 worktree、Log 只記路徑）。
// 2. 相依性：lockfile 與主 checkout 相同就把 node_modules 以 symlink（Windows 為 junction）指向主 checkout；不同就移除 symlink 後實際安裝。
// 3. 自動推敲：列出主 checkout 的 git 忽略檔，挑出設定檔樣式與相依性（只有路徑，不讀內容）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { isSafeRelPath } from './svc.mjs';

export const DEP_MODES = ['auto', 'install', 'off'];
/** 建置輸出與快取：不複製、不推敲（路徑任一段命中就排除）。 */
export const HEAVY_DIRS = new Set(['node_modules', 'bin', 'obj', 'dist', 'build', 'out', '.next', '.nuxt', '.turbo', '.cache', '.parcel-cache', '.venv', 'venv', '__pycache__', 'target', 'coverage', '.gradle', '.git', '.vs', 'packages']);
export const LIMITS = { patterns: 200, patternLength: 300, listCap: 5000, copyFiles: 1000, copyBytes: 10 * 1024 * 1024, includeBytes: 64 * 1024, suggestCap: 300 };

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const posix = (p) => String(p).replace(/\\/g, '/');
const isHeavy = (rel) => posix(rel).split('/').some((s) => HEAVY_DIRS.has(s));
const sha = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 16);

// ---------- 設定驗證 ----------
/** 單一 gitignore 樣式：非空、不含換行與 NUL、沒有 `..` 段或磁碟機；開頭 `/`（錨定根目錄）與 `!`（否定）是 gitignore 的合法語法。 */
function validatePattern(p, where) {
  if (typeof p !== 'string') throw new Error(`${where} 必須是文字（gitignore 樣式）`);
  const s = p.trim();
  if (!s) throw new Error(`${where} 不可空白`);
  if (s.length > LIMITS.patternLength) throw new Error(`${where} 過長（上限 ${LIMITS.patternLength} 字）`);
  if (/[\r\n\0]/.test(s)) throw new Error(`${where} 不可含換行`);
  if (s.startsWith('#')) throw new Error(`${where} 不可以 # 開頭（那是註解；要比對 # 開頭的檔名請寫 \\#）`);
  if (/^[A-Za-z]:|\\(?![*?[\]#!\\ ])/.test(s) || s.replace(/^!/, '').replace(/^\//, '').split('/').includes('..')) throw new Error(`${where} 必須是 worktree 內的相對樣式（不可含 ..、磁碟機或反斜線路徑）`);
  return s;
}

/**
 * 驗證並標準化單一 repo 的 worktreeInit：`{ copy?: string[], deps?: [{ path, mode, cmd? }] }`。
 * 全部選填；空物件代表「只啟用預設的相依性處理」。錯誤丟 Error（訊息可直接顯示）。
 */
export function normalizeWorktreeInit(input, name = 'worktreeInit') {
  if (input === undefined || input === null) return null;
  if (!isObj(input)) throw new Error(`${name} 必須是物件`);
  for (const k of Object.keys(input)) if (!['copy', 'deps'].includes(k)) throw new Error(`${name} 不認得欄位 ${k}（只有 copy、deps）`);
  const out = {};
  if (input.copy !== undefined && input.copy !== null) {
    if (!Array.isArray(input.copy)) throw new Error(`${name}.copy 必須是樣式清單`);
    if (input.copy.length > LIMITS.patterns) throw new Error(`${name}.copy 最多 ${LIMITS.patterns} 個樣式`);
    const copy = [...new Set(input.copy.map((p, i) => validatePattern(p, `${name}.copy[${i}]`)))];
    if (copy.length) out.copy = copy;
  }
  if (input.deps !== undefined && input.deps !== null) {
    if (!Array.isArray(input.deps)) throw new Error(`${name}.deps 必須是清單`);
    const seen = new Set();
    out.deps = input.deps.map((d, i) => {
      const w = `${name}.deps[${i}]`;
      if (!isObj(d)) throw new Error(`${w} 必須是物件 { path, mode }`);
      for (const k of Object.keys(d)) if (!['path', 'mode', 'cmd'].includes(k)) throw new Error(`${w} 不認得欄位 ${k}`);
      let p = posix(d.path ?? '').trim().replace(/^\.(\/|$)/, '').replace(/\/+$/, '');
      if (p && !isSafeRelPath(p)) throw new Error(`${w}.path 必須是 worktree 內的相對路徑（空白＝根目錄）`);
      if (seen.has(p)) throw new Error(`${w}.path 重複：${p || '（根目錄）'}`);
      seen.add(p);
      const mode = d.mode ?? 'auto';
      if (!DEP_MODES.includes(mode)) throw new Error(`${w}.mode 必須是 ${DEP_MODES.join('、')}`);
      const r = { path: p, mode };
      if (d.cmd !== undefined && d.cmd !== null && String(d.cmd).trim()) {
        if (typeof d.cmd !== 'string' || /[\r\n\0]/.test(d.cmd)) throw new Error(`${w}.cmd 必須是不含換行的指令`);
        r.cmd = d.cmd.trim();
      }
      return r;
    });
    if (!out.deps.length) delete out.deps;
  }
  return out;
}

/** 整個 `worktreeInit` 區塊（repo 名稱 → 設定）；回傳標準化結果。 */
export function normalizeWorktreeInitMap(map) {
  if (map === undefined || map === null) return {};
  if (!isObj(map)) throw new Error('worktreeInit 必須是 repo 名稱 → 設定 的物件');
  return Object.fromEntries(Object.entries(map).map(([repo, v]) => [repo, normalizeWorktreeInit(v, `worktreeInit.${repo}`) ?? {}]));
}

/** `.worktreeinclude`（gitignore 語法）→ 樣式清單：略過空行與 # 註解、去掉 CRLF；超過上限的部分捨棄。 */
export function parseIncludeFile(text) {
  return String(text).split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim() && !l.trimStart().startsWith('#')).map((l) => l.trim())
    .filter((l) => l.length <= LIMITS.patternLength && !l.includes('\0')).slice(0, LIMITS.patterns);
}

/** 讀主 checkout 根目錄的 `.worktreeinclude`；不存在回傳 []。 */
export function readIncludeFile(root, fsx = fs) {
  try {
    const p = path.join(root, '.worktreeinclude');
    if (fsx.statSync(p).size > LIMITS.includeBytes) return [];
    return parseIncludeFile(fsx.readFileSync(p, 'utf8'));
  } catch { return []; }
}

/** 設定的 copy 加上 `.worktreeinclude`（去重、保留順序）。 */
export const effectivePatterns = (cfg, root, fsx = fs) => [...new Set([...(cfg?.copy ?? []), ...readIncludeFile(root, fsx)])];

// ---------- git 列舉 ----------
/** 把路徑跳脫成可放進 gitignore 的錨定樣式（`/path/to/file`）。 */
export const toPattern = (rel) => `/${posix(rel).replace(/([\\*?[\]])/g, '\\$1').replace(/^([#!])/, '\\$1').replace(/ $/, '\\ ')}`.replace(/^\/([#!])/, '/$1');

/**
 * 主 checkout 內被 git 忽略的路徑：檔案 `files`，與整個被忽略的目錄 `dirs`（以 `/` 結尾，只列出不展開，所以 node_modules 這類大目錄是 O(1)）。
 * @param {(args:string[], cwd:string)=>Promise<string>} git 在 cwd 執行 git 並回傳 stdout
 */
export async function listIgnoredRaw(git, root) {
  const out = await git(['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory'], root);
  const entries = out.split('\0').filter(Boolean).map(posix);
  return { files: entries.filter((e) => !e.endsWith('/')), dirs: entries.filter((e) => e.endsWith('/')) };
}

/** 展開「不是建置輸出」的被忽略目錄（例如 `secrets/`）成檔案；總數受 cap 限制。 */
export async function listIgnored(git, root, { cap = LIMITS.listCap } = {}) {
  const raw = await listIgnoredRaw(git, root);
  const files = raw.files.filter((f) => !isHeavy(f));
  let truncated = false;
  for (const d of raw.dirs) {
    if (isHeavy(d)) continue;
    if (files.length >= cap) { truncated = true; break; }
    const out = await git(['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--', d], root);
    for (const f of out.split('\0').filter(Boolean).map(posix)) { if (!isHeavy(f)) files.push(f); if (files.length >= cap) { truncated = true; break; } }
  }
  const uniq = [...new Set(files)];
  return { files: uniq.slice(0, cap), truncated: truncated || uniq.length > cap };
}

/**
 * 主 checkout 內「符合樣式、且被 git 忽略」的檔案（相對路徑）。樣式交給 git 自己比對（`--exclude-from`，與 .gitignore 同語法），
 * 再與「被忽略」集合取交集：未被忽略（追蹤中或尚未加入）的檔案絕不複製；建置輸出目錄一律排除。
 */
export async function matchIgnored(git, root, patterns, { cap = LIMITS.copyFiles } = {}) {
  if (!patterns.length) return { files: [], truncated: false };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-wti-'));
  try {
    const list = path.join(dir, 'patterns');
    fs.writeFileSync(list, patterns.join('\n') + '\n');
    const [matched, ignored] = await Promise.all([git(['ls-files', '-z', '--others', '--ignored', `--exclude-from=${list}`], root), listIgnoredRaw(git, root)]);
    const fileSet = new Set(ignored.files);
    const files = matched.split('\0').filter(Boolean).map(posix).filter((f) => !isHeavy(f) && (fileSet.has(f) || ignored.dirs.some((d) => f.startsWith(d))));
    return { files: files.slice(0, cap), truncated: files.length > cap };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// ---------- 複製 ----------
const inside = (root, p) => { const r = path.relative(root, p); return r !== '' && !r.startsWith('..') && !path.isAbsolute(r); };
/** 目的地路徑沿途最深、已存在的祖先目錄的 realpath 必須仍在 worktree 內（防止經由 symlink 逃出）。 */
function ancestorInside(rootReal, dst) {
  let cur = path.dirname(dst);
  for (;;) {
    try { return inside(rootReal, fs.realpathSync(cur)) || fs.realpathSync(cur) === rootReal; } catch (e) { if (e.code !== 'ENOENT') return false; }
    const up = path.dirname(cur);
    if (up === cur) return false;
    cur = up;
  }
}

/**
 * 複製檔案（相對路徑清單）。目的地已存在不覆蓋（COPYFILE_EXCL，連 symlink 也不跟隨）；來源必須是一般檔案（symlink 略過）；
 * 路徑含 `..`、絕對路徑、或經由 symlink 會逃出 worktree 的一律略過。保留檔案權限。只回報路徑，不碰內容。
 * @returns {{copied:string[], skipped:{path:string, reason:string}[]}}
 */
export function copyFiles({ srcRoot, dstRoot, files, maxBytes = LIMITS.copyBytes }) {
  const copied = [], skipped = [];
  let rootReal;
  try { rootReal = fs.realpathSync(dstRoot); } catch { return { copied, skipped: files.map((p) => ({ path: p, reason: 'worktree 不存在' })) }; }
  for (const rel of files) {
    const skip = (reason) => skipped.push({ path: rel, reason });
    if (!isSafeRelPath(rel)) { skip('路徑不安全'); continue; }
    const src = path.join(srcRoot, rel), dst = path.join(dstRoot, rel);
    if (!inside(dstRoot, dst) || !ancestorInside(rootReal, dst)) { skip('會逃出 worktree'); continue; }
    let st;
    try { st = fs.lstatSync(src); } catch { skip('來源不存在'); continue; }
    if (!st.isFile()) { skip('不是一般檔案（symlink 不複製）'); continue; }
    if (st.size > maxBytes) { skip(`超過 ${Math.round(maxBytes / 1024 / 1024)} MB`); continue; }
    try {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      if (!ancestorInside(rootReal, dst)) { skip('會逃出 worktree'); continue; }
      fs.copyFileSync(src, dst, fs.constants.COPYFILE_EXCL);
      copied.push(rel);
    } catch (e) { skip(e.code === 'EEXIST' ? '目的地已存在' : `複製失敗（${e.code ?? e.message}）`); }
  }
  return { copied, skipped };
}

// ---------- 自動推敲 ----------
/** 設定檔樣式：.env*、appsettings*.json、*.local、*.local.*、local.settings.json、secrets.json、.npmrc…（只看檔名，不讀內容）。 */
export function isConfigLike(rel) {
  const base = posix(rel).split('/').pop();
  return /^\.env(\..+)?$/i.test(base) || /^appsettings(\..+)?\.json$/i.test(base) || /(^|\.)local(\.|$)/i.test(base) || /^(local\.settings|secrets|launchSettings)\.json$/i.test(base) || /^\.(npmrc|yarnrc\.yml)$/i.test(base);
}

const NODE_MANAGERS = [
  { manager: 'npm', lock: 'package-lock.json', install: 'npm ci --prefer-offline' },
  { manager: 'pnpm', lock: 'pnpm-lock.yaml', install: 'pnpm install --frozen-lockfile' },
  { manager: 'yarn', lock: 'yarn.lock', install: 'yarn install --frozen-lockfile' },
];
const OTHER_MANAGERS = [
  { manager: 'dotnet', lock: null, match: /\.(sln|csproj|fsproj)$/i, install: 'dotnet restore' },
  { manager: 'uv', lock: 'uv.lock', install: 'uv sync --frozen' },
  { manager: 'go', lock: 'go.sum', install: 'go mod download' },
];
/** 推敲時用 pathspec 找出相依性檔案（git 追蹤中的檔案）。 */
const DEP_PATHSPECS = [...NODE_MANAGERS.map((m) => m.lock), 'uv.lock', 'go.sum', '*.sln', '*.csproj', '*.fsproj'].map((f) => `:(glob)**/${f}`);

/** yarn 2+（berry）的 lockfile 含 `__metadata:`，凍結安裝用 `--immutable`。 */
const yarnInstall = (lockText) => (/^__metadata:/m.test(lockText) ? 'yarn install --immutable' : 'yarn install --frozen-lockfile');

/**
 * 偵測某目錄（相對 worktree，空字串＝根）的相依性管理員；沒有回傳 null。
 * node：要有 package.json 與 lockfile；dotnet：該目錄有 sln／csproj／fsproj；uv／go：有對應 lockfile。
 */
export function detectDep(root, rel = '', fsx = fs) {
  const dir = path.join(root, rel), has = (f) => { try { return fsx.statSync(path.join(dir, f)).isFile(); } catch { return false; } };
  if (has('package.json')) {
    for (const m of NODE_MANAGERS) if (has(m.lock)) return { path: rel, manager: m.manager, lock: m.lock, node: true, install: m.manager === 'yarn' ? yarnInstall(fsx.readFileSync(path.join(dir, m.lock), 'utf8').slice(0, 4096)) : m.install };
  }
  for (const m of OTHER_MANAGERS) {
    if (m.lock && has(m.lock)) return { path: rel, manager: m.manager, lock: m.lock, node: false, install: m.install };
    if (m.match) {
      let names = [];
      try { names = fsx.readdirSync(dir); } catch { /* 目錄不存在 */ }
      const hit = names.filter((n) => m.match.test(n)).sort()[0];
      if (hit) return { path: rel, manager: m.manager, lock: hit, node: false, install: m.install };
    }
  }
  return null;
}

/**
 * 自動推敲（只讀主 checkout 的路徑，不讀檔案內容）：
 * copy＝被忽略且是設定檔樣式的檔案；deps＝git 追蹤的 lockfile／專案檔所在目錄與管理員。
 */
export async function suggest({ git, root, cap = LIMITS.suggestCap, fsx = fs }) {
  const [ignored, tracked] = await Promise.all([listIgnored(git, root), git(['ls-files', '-z', '--', ...DEP_PATHSPECS], root).catch(() => '')]);
  const all = ignored.files.filter(isConfigLike).sort();
  const copy = all.slice(0, cap).map((p) => ({ path: p, pattern: toPattern(p) }));
  const dirs = [...new Set(tracked.split('\0').filter(Boolean).map(posix).filter((f) => !isHeavy(f)).map((f) => (f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '')))].sort();
  const deps = dirs.map((d) => detectDep(root, d, fsx)).filter(Boolean).map((d) => ({ ...d, mode: 'auto', hasModules: d.node && fsx.existsSync(path.join(root, d.path, 'node_modules')) }));
  return { copy, deps, total: all.length, truncated: ignored.truncated || all.length > cap, existingInclude: fsx.existsSync(path.join(root, '.worktreeinclude')) };
}

// ---------- 相依性 ----------
// 換行不列入比對：Windows 的 git autocrlf 會讓同一份 lockfile 在 worktree 變成 CRLF，內容其實相同
const fileHash = (p, fsx = fs) => { try { return sha(Buffer.from(fsx.readFileSync(p).toString('latin1').replace(/\r\n/g, '\n'), 'latin1')); } catch { return null; } };
const lstat = (p, fsx = fs) => { try { return fsx.lstatSync(p); } catch { return null; } };
const isRealDir = (p, fsx = fs) => { const s = lstat(p, fsx); return !!s && s.isDirectory(); };

/** 移除 symlink／junction 本身，絕不碰目標內容（POSIX 用 unlink；Windows 的 junction 用 rmdir）。 */
function removeLink(p, fsx = fs) {
  const s = lstat(p, fsx);
  if (!s?.isSymbolicLink()) throw new Error(`拒絕移除：${p} 不是 symlink`); // 保險：只有確認是連結才刪
  try { fsx.unlinkSync(p); } catch (e) { if (e.code === 'EPERM' || e.code === 'EISDIR') fsx.rmdirSync(p); else throw e; }
}

/** 建立目錄連結：Windows 用 junction（不需開發者模式或系統管理員）；POSIX 用一般 symlink。 */
const linkDir = (target, p, fsx = fs) => fsx.symlinkSync(target, p, process.platform === 'win32' ? 'junction' : 'dir');

/** 此連結目前是否指向 target（junction 與 symlink 都看 realpath）。 */
function linksTo(p, target, fsx = fs) { try { return fsx.realpathSync(p) === fsx.realpathSync(target); } catch { return false; } }

/**
 * 依每個目錄的設定同步相依性。回傳每個目錄的結果 `{ path, manager, action, detail }`：
 *   linked／relinked（symlink 到主 checkout）、installed（實際安裝）、up-to-date、kept（已有非本工具建立的目錄，不動）、
 *   hint（只提示建議指令）、skipped（off 或沒有 lockfile）、failed（安裝失敗，含 detail）。
 * 絕不在 symlink 狀態下安裝：安裝前一律先移除連結，並在執行前再確認一次。
 * @param {object} o
 * @param {string} o.main 主 checkout 路徑  @param {string} o.wt worktree 路徑
 * @param {{path:string, mode:string, cmd?:string}[]} o.dirs 要處理的目錄與模式
 * @param {Record<string,object>} o.records 此 worktree 的相依性紀錄（會被更新）
 * @param {(cmd:string, cwd:string)=>Promise<number>} o.install 執行安裝指令，回傳 exit code
 * @param {(line:string)=>void} o.log
 * @param {boolean} [o.force] 手動重做：連結重建、本工具安裝過的目錄重新安裝
 */
export async function syncDeps({ main, wt, dirs, records, install, log = () => {}, force = false, fsx = fs }) {
  const results = [];
  for (const d of dirs) {
    const res = (action, detail, dep) => { const r = { path: d.path, manager: dep?.manager ?? null, action, ...(detail ? { detail } : {}) }; results.push(r); return r; };
    if (d.mode === 'off') { res('skipped', '模式 off'); continue; }
    const dep = detectDep(wt, d.path, fsx);
    if (!dep) { res('skipped', '沒有 lockfile'); continue; }
    const cwd = path.join(wt, d.path), lockHash = fileHash(path.join(cwd, dep.lock), fsx) ?? sha(dep.lock), cmd = d.cmd || dep.install;
    const rec = records[d.path || '.'], setRec = (kind) => { records[d.path || '.'] = { kind, lockHash, manager: dep.manager, at: Date.now() }; };
    if (!dep.node) { // 其他生態系：預設只提示；mode=install 才執行（已安裝過同一份 lockfile 就略過）
      if (d.mode !== 'install') {
        if (force || rec?.hinted !== lockHash) { log(`[devhub] 偵測到 ${dep.manager}（${path.posix.join(d.path || '.', dep.lock)}）：建議在 ${d.path || '.'} 執行 \`${cmd}\`（deps.mode 設為 install 可自動執行）`); records[d.path || '.'] = { ...rec, hinted: lockHash }; }
        res('hint', cmd, dep); continue;
      }
      if (!force && rec?.kind === 'installed' && rec.lockHash === lockHash) { res('up-to-date', null, dep); continue; }
      log(`[devhub] worktree 初始化：${d.path || '.'} 執行 ${cmd}`);
      const code = await install(cmd, cwd);
      if (code !== 0) { res('failed', `${cmd} 失敗（exit ${code}）`, dep); continue; }
      setRec('installed'); res('installed', cmd, dep); continue;
    }
    const mod = path.join(cwd, 'node_modules'), mainMod = path.join(main, d.path, 'node_modules');
    const sameLock = fileHash(path.join(main, d.path, dep.lock), fsx) === lockHash && isRealDir(mainMod, fsx);
    let st = lstat(mod, fsx);
    if (d.mode === 'auto' && sameLock) {
      if (st?.isSymbolicLink()) {
        if (!force && linksTo(mod, mainMod, fsx)) { setRec('linked'); res('up-to-date', '已連結到主 checkout', dep); continue; }
        removeLink(mod, fsx);
        st = null;
      } else if (st?.isDirectory()) {
        if (rec?.kind === 'installed') { fsx.rmSync(mod, { recursive: true, force: true }); st = null; log(`[devhub] worktree 初始化：lockfile 與主 checkout 相同，移除先前安裝的 ${path.posix.join(d.path || '.', 'node_modules')} 改為連結`); } // 只刪本工具安裝的
        else { res('kept', '已有 node_modules（不是本工具建立，不更動）', dep); continue; }
      }
      if (!st) {
        try { linkDir(mainMod, mod, fsx); setRec('linked'); log(`[devhub] worktree 初始化：${path.posix.join(d.path || '.', 'node_modules')} → 主 checkout（lockfile 相同）`); res('linked', mainMod, dep); continue; }
        catch (e) { log(`[devhub] 無法建立連結（${e.code ?? e.message}），改為實際安裝`); }
      }
    }
    // 需要實際安裝：先確保 node_modules 不是連結，否則 install 會改到主 checkout
    if (st?.isSymbolicLink()) { removeLink(mod, fsx); st = null; log(`[devhub] worktree 初始化：lockfile 與主 checkout 不同，移除 node_modules 連結後安裝`); }
    if (st?.isDirectory()) {
      if (rec?.kind === 'installed' && rec.lockHash === lockHash && !force) { res('up-to-date', null, dep); continue; }
      if (rec?.kind !== 'installed') { res('kept', '已有 node_modules（不是本工具建立，不更動）', dep); continue; }
    }
    if (lstat(mod, fsx)?.isSymbolicLink()) { res('failed', 'node_modules 仍是連結，拒絕安裝（會改到主 checkout）', dep); continue; }
    log(`[devhub] worktree 初始化：${d.path || '.'} 執行 ${cmd}`);
    const code = await install(cmd, cwd);
    if (lstat(mod, fsx)?.isSymbolicLink()) { res('failed', '安裝後 node_modules 變成連結，請檢查', dep); continue; }
    if (code !== 0) { // 失敗：目錄還在（安裝到一半）就讓紀錄的 lockHash 失效，之後切回舊 lockfile 才不會誤判 up-to-date；目錄不在就刪紀錄
      if (isRealDir(mod, fsx)) records[d.path || '.'] = { kind: 'installed', lockHash: null, manager: dep.manager, at: Date.now() }; else delete records[d.path || '.'];
      res('failed', `${cmd} 失敗（exit ${code}）`, dep); continue;
    }
    setRec('installed'); res('installed', cmd, dep);
  }
  return results;
}

/**
 * 要處理的相依性目錄：設定了 deps 就用它；沒設定時自動偵測（worktree 根目錄與各服務的 cwd，模式 auto）。
 * @param {{path:string,mode:string}[]|undefined} deps @param {string[]} serviceCwds
 */
export function depDirs(deps, serviceCwds) {
  if (deps) return deps;
  const dirs = new Set(['', ...serviceCwds.map((c) => posix(c ?? '').replace(/^\.(\/|$)/, '').replace(/\/+$/, '')).filter((c) => isSafeRelPath(c))]);
  return [...dirs].map((p) => ({ path: p, mode: 'auto' }));
}

// ---------- 總流程 ----------
/**
 * 初始化一個 worktree（冪等）。主 checkout 本身不處理。
 * 複製：沒有紀錄、樣式變了或 force 時執行；相依性：每次呼叫都檢查（lockfile 可能因切換分支而變）。
 * @param {object} o
 * @param {object|null} o.cfg 該 repo 的 worktreeInit（已標準化）；null＝未啟用
 * @param {{path:string, isMain?:boolean}} o.wt @param {string} o.main 主 checkout 路徑
 * @param {Record<string,object>} o.store 狀態檔的 worktreeInit（路徑 → 紀錄，會被更新）
 * @param {string[]} o.serviceCwds 此 repo 各服務的 cwd（沒設 deps 時用來找相依性目錄）
 * @returns {Promise<{skipped?:string, copy?:object, deps?:object[], changed:boolean}>}
 */
export async function initWorktree({ cfg, wt, main, store, git, install, log = () => {}, serviceCwds = [], force = false, fsx = fs }) {
  if (!cfg) return { skipped: '未設定 worktreeInit', changed: false };
  if (wt.isMain || (main && path.resolve(main) === path.resolve(wt.path))) return { skipped: '主 checkout 不處理', changed: false };
  if (!main) return { skipped: '找不到主 checkout', changed: false };
  const rec = (store[wt.path] ??= {});
  const patterns = effectivePatterns(cfg, main, fsx), phash = sha(patterns.join('\n'));
  let copy;
  if (patterns.length && (force || rec.copy?.hash !== phash)) {
    try {
      const m = await matchIgnored(git, main, patterns);
      const r = copyFiles({ srcRoot: main, dstRoot: wt.path, files: m.files });
      for (const f of r.copied) log(`[devhub] worktree 初始化：複製 ${f}`);
      for (const s of r.skipped) if (s.reason !== '目的地已存在') log(`[devhub] worktree 初始化：略過 ${s.path}（${s.reason}）`);
      if (m.truncated) log(`[devhub] worktree 初始化：符合的檔案超過 ${LIMITS.copyFiles} 個，只處理前 ${LIMITS.copyFiles} 個`);
      rec.copy = { hash: phash, at: Date.now(), copied: r.copied.length };
      copy = { ...r, truncated: m.truncated };
    } catch (e) { // 列舉失敗（例如主 checkout 不是 git repo）：記警告、不擋啟動，也不留紀錄，下次啟動再試
      log(`[devhub] 警告：worktree 初始化的設定檔複製失敗：${e.message}`);
      copy = { copied: [], skipped: [], error: e.message };
    }
  } else if (!patterns.length && rec.copy) delete rec.copy;
  rec.deps ??= {};
  const deps = await syncDeps({ main, wt: wt.path, dirs: depDirs(cfg.deps, serviceCwds), records: rec.deps, install, log, force, fsx });
  return { copy, deps, changed: true };
}
