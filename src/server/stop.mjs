// 停止服務：單一總期限，等「程序群組全數結束且 port 釋放」，逾時（或被要求強制）對群組與 port 監聽者一起強制結束
// （POSIX：SIGKILL；Windows：taskkill /T /F）。作業系統差異全在 platform.mjs。
import { plat as defaultPlat } from '../shared/platform.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 群組內是否還有存活程序（含 EPERM 視為存活）。 */
export const groupAlive = (pgid, plat = defaultPlat) => plat.groupAlive(pgid);

/**
 * @param {object} o
 * @param {number|null} o.pgid 受管服務的程序群組 leader；外部佔用者為 null
 * @param {number} o.port 服務 port
 * @param {number} o.graceMs 總期限（毫秒），含 SIGTERM 之後的所有等待
 * @param {() => Promise<number[]>} o.listenerPids port 的監聽者
 * @param {(port:number) => Promise<boolean>} o.isListening
 * @param {{force:boolean}} [o.ctl] 呼叫端把 force 設成 true 即立即強制結束
 * @param {(pids:number[]) => Promise<void>} [o.beforeKill] 砍監聽者前的檢查（例如拒絕系統程序），丟錯即中止
 * @returns {Promise<{forced:boolean}>}
 */
export async function terminate({ pgid, port, graceMs, listenerPids, isListening, ctl = { force: false }, beforeKill, settleMs = 2000, plat = defaultPlat }) {
  // graceful=false 表示優雅停止訊號無法送達（Windows 的 taskkill 不加 /F 對無視窗的主控台程式無效），不必空等期限
  let graceful = true;
  if (pgid) graceful = plat.signalGroup(pgid, 'TERM');
  else {
    const pids = await listenerPids();
    await beforeKill?.(pids);
    for (const pid of pids) graceful = plat.signalPid(pid, 'TERM') && graceful;
  }
  const done = async () => !(pgid && plat.groupAlive(pgid)) && !(await isListening(port));
  const end = Date.now() + graceMs;
  while (graceful && !ctl.force && Date.now() < end) { if (await done()) return { forced: false }; await sleep(200); }
  if (await done()) return { forced: false };
  const pids = await listenerPids();
  await beforeKill?.(pids);
  if (pgid) plat.signalGroup(pgid, 'KILL');
  for (const pid of pids) plat.signalPid(pid, 'KILL');
  const settle = Date.now() + settleMs;
  while (Date.now() < settle) { if (await done()) return { forced: true }; await sleep(100); }
  throw new Error(`port ${port} 仍被占用，無法停止`);
}
