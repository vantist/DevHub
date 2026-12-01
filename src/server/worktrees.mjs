// git 備援的 worktree 來源：設定檔的 repos（名稱 → 主 checkout 路徑），以 `git worktree list --porcelain` 取得。
// 沒有 Orca（例如 Windows 同事）時使用；有 Orca 時以 Orca 為準，只補 Orca 沒有的 repo。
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
 * 以 git 取得各 repo 的 worktree。單一 repo 失敗只記錄在 errors，不影響其他 repo。
 * @returns {Promise<{groups:Record<string,{path:string,branch:string,isMain:boolean}[]>, remotes:Record<string,string>, errors:string[]}>}
 */
export async function gitWorktrees({ repos, run, plat = defaultPlat, expandHome = plat.expandHome }) {
  const groups = {}, remotes = {}, errors = [];
  await Promise.all(Object.entries(repos).map(async ([name, p]) => {
    const dir = expandHome(p);
    try {
      const list = parseWorktreePorcelain((await run('git', ['-C', dir, 'worktree', 'list', '--porcelain'], { timeout: 10_000 })).stdout, plat);
      if (!list.length) throw new Error('沒有任何 worktree');
      groups[name] = list.sort((a, b) => b.isMain - a.isMain || a.branch.localeCompare(b.branch));
    } catch (e) { errors.push(`repos.${name}（${dir}）：${e.message}`); return; }
    try {
      const url = (await run('git', ['-C', dir, 'config', '--get', 'remote.origin.url'], { timeout: 5000 })).stdout.trim();
      if (url) remotes[name] = stripCredentials(url);
    } catch { /* 沒有 origin 就沒有 GitLab 專案名稱 */ }
  }));
  return { groups, remotes, errors };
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
