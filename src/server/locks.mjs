// 工作區鎖定：只用 `git worktree lock`，不另存狀態檔。鎖定與保留（claim）分開：保留是短時間別把服務切走，鎖定是這個工作區不要刪。
// 讀取直接看 git 的管理目錄（不跑 git、不受 worktree 快取影響，別人解鎖立刻看得到）。
// 這不是授權機制：任何人都能直接下 `git worktree unlock`，`rm -rf` 與 `git worktree remove -f -f` 也擋不住。
import fs from 'node:fs';
import path from 'node:path';

const MARK = / \[devhub by=([\w.:@-]+)(?: sid=([\w.:@-]+))? at=([\w.:+-]+)\]$/;

/** 鎖定原因後面附上建立者、session、時間（git 只存一段文字）。 */
export const formatLockReason = (reason, { actor, session, at }) => `${reason} [devhub by=${actor}${session ? ` sid=${session}` : ''} at=${at}]`;

/** 解析 git 的鎖定原因；不是 devhub 上的鎖（沒有標記）source 為 external。 */
export function parseLockReason(raw) {
  const m = MARK.exec(raw);
  return m ? { source: 'devhub', reason: raw.slice(0, m.index), by: m[1], session: m[2] ?? null, at: m[3] } : { source: 'external', reason: raw, by: null, session: null, at: null };
}

/** 把鎖定資訊寫成一句話：解鎖前要先看的訊息。 */
export const describeLock = (l) => (l.source === 'devhub'
  ? `原因：${l.reason}；建立者：${l.by}；時間：${l.at}`
  : `其他工具上的鎖，原因：${l.reason || '（未提供）'}；建立者與時間不明`);

const readText = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null; throw e; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
/** 連到的 git 管理目錄；`.git` 是資料夾（主 checkout）就是它自己，不存在回 null。 */
function gitDirOf(dir) {
  const g = path.join(dir, '.git');
  if (isDir(g)) return g;
  const m = /^gitdir: (.+)$/m.exec(readText(g) ?? '');
  return m ? path.resolve(dir, m[1].trim()) : null;
}
const commonDirOf = (gitDir) => { const c = readText(path.join(gitDir, 'commondir')); return c ? path.resolve(gitDir, c) : gitDir; };

/** 某個管理目錄的鎖；沒鎖回 null。 */
export const lockAt = (adminDir) => { const raw = readText(path.join(adminDir, 'locked')); return raw === null ? null : parseLockReason(raw); };

/**
 * 改寫已上鎖工作區的原因，全程保持鎖定。git 沒有改原因的指令，先 unlock 再 lock 會有空窗
 * （清理工具可趁機刪除，第二步失敗原鎖也沒了），所以直接以 rename 原子替換 `locked` 檔。
 */
export function rewriteLockReason(adminDir, raw) {
  const tmp = path.join(adminDir, `locked.devhub-${process.pid}`);
  try {
    fs.writeFileSync(tmp, raw);
    fs.renameSync(tmp, path.join(adminDir, 'locked'));
  } finally { fs.rmSync(tmp, { force: true }); }
}

/**
 * 路徑所在的 git 工作區：往上找第一個 `.git`。submodule（沒有 commondir）略過繼續往上。
 * @returns {null|{root:string, main:boolean, adminDir:string, commonDir:string}}
 */
export function worktreeAt(p) {
  for (let dir = path.resolve(p); ; dir = path.dirname(dir)) {
    const gitDir = gitDirOf(dir);
    if (gitDir) {
      const commonDir = commonDirOf(gitDir), main = commonDir === gitDir;
      if (!main || isDir(path.join(dir, '.git'))) return { root: dir, main, adminDir: gitDir, commonDir };
    }
    if (path.dirname(dir) === dir) return null;
  }
}

/** 某個 repo（主 checkout 路徑）所有上鎖的工作區，含目錄已被刪掉的。 */
export function repoLocks(main) {
  const gitDir = gitDirOf(main);
  if (!gitDir) return [];
  const commonDir = commonDirOf(gitDir), dir = path.join(commonDir, 'worktrees');
  let names = [];
  try { names = fs.readdirSync(dir); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  return names.flatMap((n) => {
    const admin = path.join(dir, n), lock = lockAt(admin), link = lock && readText(path.join(admin, 'gitdir'));
    if (!link) return [];
    const wt = path.dirname(path.resolve(admin, link));
    return [{ path: wt, commonDir, adminDir: admin, missing: !fs.existsSync(wt), ...lock }];
  });
}
