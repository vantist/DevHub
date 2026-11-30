// 容器服務的映像建置：Containerfile／Dockerfile 偵測、context 雜湊（尊重 .dockerignore）、build／run 參數組裝與可取消的建置程序。
// 純邏輯與可注入的 I/O 放在這裡，devhub.mjs 只負責接上 worktree、Log 與狀態。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** 映像標籤：記錄建置時的 context 雜湊，下次啟動比對就知道要不要重建。 */
export const L_BUILD = 'devhub.build-hash';
/** 容器標籤：devhub 建立的容器（只有這些才會被 devhub 移除重建）。 */
export const L_MANAGED = 'devhub.managed', L_SERVICE = 'devhub.service', L_HASH = 'devhub.hash';
export const BUILD_TIMEOUT_MS = 20 * 60_000;
const MAX_FILES = 20_000, MAX_BYTES = 1024 ** 3;

const sha = (...parts) => { const h = crypto.createHash('sha256'); for (const p of parts) { h.update(p); h.update('\0'); } return h.digest('hex'); };

/** context 內的建置檔：明確指定 file 就用它，否則 Containerfile 優先、其次 Dockerfile。回傳相對 context 的路徑。 */
export function findContainerfile(contextDir, file) {
  const cands = file ? [file] : ['Containerfile', 'Dockerfile'];
  const hit = cands.find((f) => fs.existsSync(path.join(contextDir, f)) && fs.statSync(path.join(contextDir, f)).isFile());
  if (!hit) throw new Error(file ? `找不到建置檔：${path.join(contextDir, file)}` : `context 內沒有 Containerfile 或 Dockerfile：${contextDir}`);
  return hit;
}

// ---------- .dockerignore ----------
const globRe = (g) => new RegExp('^' + g.split('**').map((p) => p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')).join('.*') + '$');

/** 解析 ignore 檔文字 → 比對函式 (相對路徑) => 是否排除。規則依序、後面的覆蓋前面；`!` 取消排除；符合上層資料夾也算符合。 */
export function ignoreMatcher(text) {
  const rules = String(text || '').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => {
    const neg = l.startsWith('!');
    const g = (neg ? l.slice(1) : l).replace(/^\/+/, '').replace(/\/+$/, '');
    return { neg, re: globRe(path.posix.normalize(g)) };
  });
  return (rel) => {
    const parts = rel.split('/');
    let ignored = false;
    for (const { neg, re } of rules) if (parts.some((_, i) => re.test(parts.slice(0, i + 1).join('/')))) ignored = !neg;
    return ignored;
  };
}

/** 讀 ignore 檔：`<建置檔>.dockerignore` → `.containerignore` → `.dockerignore`（與引擎相同的優先順序）。 */
export function loadIgnore(contextDir, file) {
  for (const n of [`${file}.dockerignore`, '.containerignore', '.dockerignore']) {
    try { return ignoreMatcher(fs.readFileSync(path.join(contextDir, n), 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
  return () => false;
}

/**
 * context 內容＋建置參數的雜湊。排除 .dockerignore 指到的檔案與 `.git`；建置檔本身一律納入。
 * 檔案過多或過大直接丟錯（多半是缺少 .dockerignore，例如把 node_modules 送進 context）。
 */
export function hashContext({ contextDir, file, args = {}, target = '', maxFiles = MAX_FILES }) {
  const ignored = loadIgnore(contextDir, file);
  const entries = [];
  let bytes = 0;
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(contextDir, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (r === '.git' || (ignored(r) && r !== file)) continue;
      const abs = path.join(contextDir, r);
      if (e.isDirectory()) { walk(r); continue; }
      if (entries.length >= maxFiles) throw new Error(`build context 檔案超過 ${maxFiles} 個，請加 .dockerignore 排除不需要的目錄（例如 node_modules）`);
      if (e.isSymbolicLink()) { entries.push(`${r}\0->${fs.readlinkSync(abs)}`); continue; }
      const buf = fs.readFileSync(abs);
      bytes += buf.length;
      if (bytes > MAX_BYTES) throw new Error('build context 超過 1 GB，請加 .dockerignore 排除不需要的檔案');
      entries.push(`${r}\0${buf.length}\0${sha(buf)}`);
    }
  };
  walk('');
  const ordered = Object.keys(args).sort().map((k) => `${k}=${args[k]}`);
  return sha('devhub-build-v1', file, target, JSON.stringify(ordered), ...entries);
}

// ---------- 名稱與參數 ----------
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9_.-]+/g, '-').replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '').slice(0, 40);

/** 自動映像名稱：`devhub/<repo>-<key>:<worktree 資料夾>`；沒有 repo 時 `devhub/<key>:latest`。 */
export const autoImageTag = ({ repo, key, worktreePath }) => `devhub/${slug(repo ? `${repo}-${key}` : key) || 'service'}:${(worktreePath && slug(path.basename(worktreePath))) || 'latest'}`;

/** `build` 設定（字串或物件）→ 物件。 */
export const buildSpec = (b) => (typeof b === 'string' ? { context: b } : { ...b });

/** `<engine> build` 的參數；context 與建置檔一律傳絕對路徑。 */
export const buildArgv = ({ tag, hash, contextDir, file, args = {}, target }) => [
  'build', '-t', tag, '-f', path.join(contextDir, file),
  '--label', `${L_BUILD}=${hash}`, // 映像只帶雜湊；devhub.managed 只標在容器上（標籤會被容器繼承，不能讓使用者自己 run 的容器看起來像 devhub 建立的）
  ...Object.entries(args).flatMap(([k, v]) => ['--build-arg', `${k}=${v}`]),
  ...(target ? ['--target', target] : []),
  contextDir,
];

/**
 * 容器的 `run` 參數（不含 image）與重建判斷用雜湊。
 * 雜湊涵蓋映像 id 與全部執行參數：映像重建或任何參數改變，下次啟動就會移除舊容器重建。
 * 有 build 但沒寫 ports、卻有 port 時，預設發佈 port:port（容器內服務聽同一個 port）。
 */
export function managedRun({ key, svc, root, imageId }) {
  const ports = svc.ports?.length ? svc.ports : svc.port ? [`${svc.port}:${svc.port}`] : [];
  // 相對路徑只轉 host 側；container 側與 :ro 等後綴原樣（Windows 的 path.join 會把整串的 / 換成 \）
  const vols = (svc.volumes || []).map((v) => {
    if (!v.startsWith('.')) return v;
    const i = v.indexOf(':');
    return i > 0 ? `${path.join(root, v.slice(0, i))}${v.slice(i)}` : path.join(root, v);
  });
  const env = Object.entries(svc.environment || {}).map(([k, v]) => `${k}=${v}`);
  const hash = sha('devhub-run-v1', imageId, JSON.stringify([ports, vols, env, svc.createArgs || []]));
  const runArgs = [
    '--label', `${L_MANAGED}=1`, '--label', `${L_SERVICE}=${key}`, '--label', `${L_HASH}=${hash}`,
    ...ports.flatMap((p) => ['-p', p]), ...env.flatMap((e) => ['-e', e]), ...vols.flatMap((v) => ['-v', v]), ...(svc.createArgs || []),
  ];
  return { hash, runArgs };
}

// ---------- 建置程序 ----------
/**
 * 執行建置指令並把輸出寫進 fd（Log）；逾時或 signal 中止時終止程序並丟錯。回傳 exit code。
 * @param {{spawn:Function, cmd:string, args:string[], cwd:string, env:object, fd:number, timeoutMs?:number, signal?:AbortSignal, killGraceMs?:number}} o
 */
export function spawnBuild({ spawn, cmd, args, cwd, env, fd, timeoutMs = BUILD_TIMEOUT_MS, signal, killGraceMs = 5000 }) {
  return new Promise((resolve, reject) => {
    let why = null, timer, killer;
    const child = spawn(cmd, args, { cwd, env, stdio: ['ignore', fd, fd] });
    const stop = (reason) => {
      if (why) return;
      why = reason;
      child.kill('SIGTERM');
      killer = setTimeout(() => child.kill('SIGKILL'), killGraceMs);
    };
    timer = setTimeout(() => stop(`建置逾時（超過 ${Math.round(timeoutMs / 60_000)} 分鐘）`), timeoutMs);
    const onAbort = () => stop('建置已取消');
    if (signal?.aborted) onAbort(); else signal?.addEventListener('abort', onAbort, { once: true });
    const done = () => { clearTimeout(timer); clearTimeout(killer); signal?.removeEventListener('abort', onAbort); };
    child.once('error', (e) => { done(); reject(new Error(`無法執行 ${cmd}：${e.message}`)); });
    child.once('exit', (code, sig) => { done(); why ? reject(new Error(why)) : resolve(code ?? (sig ? 128 : 1)); });
  });
}

/**
 * 確保映像是最新的：標籤雜湊與目前 context 相同就略過，否則（或 force）建置。
 * @param {{imageInfo:(tag:string)=>Promise<{id:string,labels:object}|null>, build:(argv:string[])=>Promise<number>, hash:string, tag:string, argvOf:(hash:string)=>string[], force?:boolean, log?:(s:string)=>void}} o
 * @returns {Promise<{built:boolean, imageId:string}>}
 */
export async function ensureImage({ imageInfo, build, hash, tag, argvOf, force = false, log = () => {} }) {
  const cur = await imageInfo(tag);
  if (cur && !force && cur.labels?.[L_BUILD] === hash) return { built: false, imageId: cur.id };
  log(`[devhub] ${force ? '強制' : cur ? 'context 已變更，重新' : '首次'}建置映像 ${tag}\n`);
  const code = await build(argvOf(hash));
  if (code !== 0) throw Object.assign(new Error(`映像建置失敗（exit ${code}）：${tag}`), { buildFailed: true });
  const made = await imageInfo(tag);
  if (!made) throw new Error(`建置完成但找不到映像 ${tag}`);
  return { built: true, imageId: made.id };
}
