// git 的 worktree 來源：設定檔的 repos、自動探索的 repo（agent 呼叫時登記、服務選過的 worktree）與 Orca 各 repo 的主 checkout，
// 一律以 `git worktree list --porcelain` 取得；Orca 只補顯示名稱，沒有 Orca 也完整運作。結果依 .git 的變動快取，不必每次都跑 git。
import fs from 'node:fs';
import path from 'node:path';
import { plat as defaultPlat } from '../shared/platform.mjs';

/** 解析 `git worktree list --porcelain`：第一筆為主 worktree；略過 bare 與已失效（prunable）的。 */
export function parseWorktreePorcelain(text, plat = defaultPlat) {
  const out = [];
  for (const [i, block] of String(text).split(/\r?\n\r?\n/).map((b) => b.trim()).filter(Boolean).entries()) {
    const f = Object.fromEntries(block.split(/\r?\n/).map((l) => { const s = l.indexOf(' '); return s < 0 ? [l, true] : [l.slice(0, s), l.slice(s + 1)]; }));
    if (typeof f.worktree !== 'string' || f.bare || f.prunable) continue;
    const p = plat.nativePath(f.worktree);
    out.push({ path: p, branch: (typeof f.branch === 'string' ? f.branch.replace(/^refs\/heads\//, '') : '') || plat.path.basename(p), isMain: i === 0 });
  }
  return out;
}

/** 設定的 repos 只接受 名稱 → 非空字串路徑；其餘（格式錯誤）列入 errors。 */
export function normalizeRepos(repos) {
  const ok = {}, errors = [];
  if (repos === undefined || repos === null) return { ok, errors };
  if (typeof repos !== 'object' || Array.isArray(repos)) return { ok, errors: ['repos 必須是 名稱 → 路徑 的物件'] };
  for (const [name, p] of Object.entries(repos)) {
    if (typeof p === 'string' && p.trim()) ok[name] = p.trim(); else errors.push(`repos.${name} 必須是主 checkout 的路徑`);
  }
  return { ok, errors };
}

/** 去掉 remote URL 內的認證資訊（user:token@）。 */
export const stripCredentials = (u) => u.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^@/]*@/i, '$1');

/**
 * 快取簽章：主 checkout 的 .git/HEAD、.git/worktrees 與各 worktree 的 HEAD 的 mtime（新增／移除 worktree、切換分支都會變），
 * 加上已知 worktree 目錄是否還在（直接刪目錄不會動到 .git）。.git 不是目錄（例如 submodule）時回傳 null，只靠較短的 TTL。
 */
export function gitSignature(main, list, fsx = fs) {
  const g = path.join(main, '.git');
  try { if (!fsx.statSync(g).isDirectory()) return null; } catch { return null; }
  const mtime = (p) => { try { return fsx.statSync(p).mtimeMs; } catch { return 0; } };
  const parts = [mtime(path.join(g, 'HEAD')), mtime(path.join(g, 'worktrees'))];
  let names = [];
  try { names = fsx.readdirSync(path.join(g, 'worktrees')).sort(); } catch { /* 沒有其他 worktree */ }
  for (const n of names) parts.push(n, mtime(path.join(g, 'worktrees', n, 'HEAD')));
  for (const w of list) parts.push(fsx.existsSync(w.path) ? 1 : 0);
  return parts.join('|');
}

/**
 * 每個 repo 目錄的 git 結果快取：簽章（見 gitSignature）沒變且未超過 ttlMs 就沿用；沒有簽章時只沿用 shortTtlMs。force 一律重跑。
 * @returns {{get:(dir:string, load:()=>Promise<{list:{path:string,isMain:boolean}[]}>, force?:boolean)=>Promise<any>, clear:()=>void}}
 */
export function createGitCache({ ttlMs = 10 * 60_000, shortTtlMs = 30_000, now = Date.now, sig = gitSignature } = {}) {
  const m = new Map();
  return {
    async get(dir, load, force = false) {
      const hit = m.get(dir), age = hit ? now() - hit.at : Infinity;
      if (!force && hit && (hit.sig === null ? age < shortTtlMs : age < ttlMs && sig(hit.main, hit.value.list) === hit.sig)) return hit.value;
      const value = await load();
      const main = value.list.find((w) => w.isMain)?.path ?? value.list[0]?.path;
      m.set(dir, { value, at: now(), main, sig: main ? sig(main, value.list) : null });
      return value;
    },
    clear: () => m.clear(),
  };
}

/**
 * 以 git 取得各 repo 的 worktree。單一 repo 失敗只記錄在 errors，不影響其他 repo。有 cache 時依 .git 的變動沿用上次結果。
 * @returns {Promise<{groups:Record<string,{path:string,branch:string,isMain:boolean}[]>, remotes:Record<string,string>, errors:string[]}>}
 */
export async function gitWorktrees({ repos, run, plat = defaultPlat, expandHome = plat.expandHome, cache = null, force = false }) {
  const groups = {}, remotes = {}, errors = [];
  await Promise.all(Object.entries(repos).map(async ([name, p]) => {
    const dir = expandHome(p);
    const load = async () => {
      const list = parseWorktreePorcelain((await run('git', ['-C', dir, 'worktree', 'list', '--porcelain'], { timeout: 10_000 })).stdout, plat);
      if (!list.length) throw new Error('沒有任何 worktree');
      let remote = '';
      try { remote = stripCredentials((await run('git', ['-C', dir, 'config', '--get', 'remote.origin.url'], { timeout: 5000 })).stdout.trim()); } catch { /* 沒有 origin 就沒有 GitLab 專案名稱 */ }
      return { list, remote };
    };
    try {
      const { list, remote } = cache ? await cache.get(dir, load, force) : await load();
      groups[name] = list.map((w) => ({ ...w })).sort((a, b) => b.isMain - a.isMain || a.branch.localeCompare(b.branch));
      if (remote) remotes[name] = remote;
    } catch (e) { errors.push(`repos.${name}（${dir}）：${e.message}`); }
  }));
  return { groups, remotes, errors };
}

/**
 * 把 git 取得的 worktree 併入既有清單，以路徑為鍵去重（Windows 路徑不分大小寫，由 samePath 決定）：
 * - into：併入指定的既有 repo（Orca 的 repo 加上 git 才看得到的 worktree，例如 Claude Code、Codex 以 git 開的），名稱與既有欄位不變；
 * - 其餘：與既有 repo 共用任一路徑就略過（同一個 repo 已經列出），名稱已被占用也略過，否則成為新的 repo。
 * hidden 是 Orca 已封存的路徑，git 也列出時不顯示。回傳是否有新增任何 worktree。
 * @param {Record<string,{path:string}[]>} groups 會被就地修改
 * @param {{name:string, list:{path:string}[], into?:string}[]} adds
 */
export function mergeWorktrees(groups, adds, { samePath, hidden = [] }) {
  const has = (list, p) => list.some((w) => samePath(w.path, p));
  const all = () => Object.values(groups).flat();
  let added = false;
  for (const { name, list, into } of adds) {
    const fresh = list.filter((w) => !has(hidden, w.path));
    if (into) {
      const target = groups[into];
      if (!target) continue;
      for (const w of fresh) if (!has(target, w.path) && !has(all(), w.path)) { target.push(w); added = true; }
      continue;
    }
    if (groups[name] || fresh.some((w) => has(all(), w.path)) || !fresh.length) continue;
    groups[name] = fresh; added = true;
  }
  return added;
}

/** 自動探索的 repo 名稱：主 checkout 的資料夾名稱；已被使用就加 -2、-3…。 */
export function uniqueRepoName(main, taken, plat = defaultPlat) {
  const base = plat.path.basename(main) || 'repo';
  let n = base;
  for (let i = 2; taken(n); i++) n = `${base}-${i}`;
  return n;
}

/**
 * 執行中的服務所在的 worktree 是否已被刪除。回傳 null（沒問題或無法判斷）、'dir'（目錄已不存在，最確定）、
 * 'source'（目錄還在，但來源清單沒有它，例如被 Orca 封存）。
 * 暫時讀不到來源不亂報：只有 `trusted`（這次清單是在服務啟動後、成功取得的新清單）且該 repo 有非空清單時才採信清單比對。
 * @param {{wt:string, list?:{path:string}[], trusted:boolean, dirExists:boolean, samePath:(a:string,b:string)=>boolean}} o
 * @returns {null|'dir'|'source'}
 */
export function worktreeGone({ wt, list, trusted, dirExists, samePath }) {
  if (!wt) return null;
  if (!dirExists) return 'dir';
  if (trusted && list?.length && !list.some((w) => samePath(w.path, wt))) return 'source';
  return null;
}

/**
 * 切換選單的補充欄位：每個 worktree 有沒有未提交變更、最後一次 commit 的時間。只在使用者打開選單時查，不進 /api/state 的輪詢。
 * 單一 worktree 讀取失敗回 null（介面不顯示該欄），不影響其他。status 帶 --no-optional-locks，避免查詢本身改寫 index。
 * @param {{path:string}[]} list
 * @returns {Promise<{path:string, dirty:boolean|null, lastCommitAt:number|null}[]>}
 */
export async function worktreeDetails(list, run) {
  return Promise.all(list.map(async ({ path: p }) => {
    const [st, lg] = await Promise.allSettled([
      run('git', ['--no-optional-locks', '-C', p, 'status', '--porcelain'], { timeout: 5000 }),
      run('git', ['-C', p, 'log', '-1', '--format=%ct'], { timeout: 5000 }),
    ]);
    const sec = lg.status === 'fulfilled' ? Number(lg.value.stdout.trim()) : NaN;
    return { path: p, dirty: st.status === 'fulfilled' ? st.value.stdout.trim() !== '' : null, lastCommitAt: Number.isFinite(sec) && sec > 0 ? sec * 1000 : null };
  }));
}
