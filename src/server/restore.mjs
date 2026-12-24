// 伺服器啟動時恢復沒被主動停止、程序卻已不在的服務（server.restoreOnBoot，預設關閉；名稱沿用舊版）：開機時間判斷與設定讀取。實際流程在 main.mjs。
import os from 'node:os';

/** 開機時間推算值的容許誤差：uptime 只到秒、系統校時會讓推算值小幅漂移；兩次真正的開機不會這麼近。 */
export const BOOT_TOLERANCE_MS = 60_000;

/** 這次開機的時間（毫秒）。DEVHUB_BOOT_TIME 供測試模擬重開機。 */
export const bootTime = (env = process.env, now = Date.now(), uptimeSec = os.uptime()) => Number(env.DEVHUB_BOOT_TIME) || now - uptimeSec * 1000;

/** 上次伺服器記下的開機時間 last 與這次不同＝中間重開機過。沒有紀錄（舊版升上來、首次啟動）不算。 */
export const rebootedSince = (last, boot) => Number.isFinite(last) && boot - last > BOOT_TOLERANCE_MS;

/** 開機前啟動的程序一定已經不在了；它的 pid 可能被別的程式重用，不能再拿來判斷存活或停止。 */
export const fromBeforeBoot = (proc, boot) => proc.startedAt < boot - BOOT_TOLERANCE_MS;

/** @param {object} raw services.json 解析後的內容 */
export const restoreOnBootOf = (raw) => raw?.server?.restoreOnBoot === true;

/** 舊狀態檔（沒有 identity）才用的容許誤差：ps 只到秒，紀錄是 spawn 之後才取的時間。 */
export const START_TOLERANCE_MS = 10_000;

const SH_WRAPPER = '/bin/sh -c ';
const psParts = (s) => { const i = s.indexOf('|'), j = s.indexOf('|', i + 1); return i < 0 || j < 0 ? null : [s.slice(0, i), s.slice(i + 1, j), s.slice(j + 1)]; };

/**
 * 啟動時記下的身分 rec 與現在查到的 now 是否同一個程序：原值相同即是。
 * 例外：POSIX 身分是 `lstart|uid|指令列`，服務是 `/bin/sh -c <cmd>` 啟動的，shell 可能 exec 成 <cmd> 本身而讓指令列變了
 * （啟動後不久才查到的紀錄是 sh 的樣子）；這種只要開始時間與 uid 一致就視為同一個。代價：同一秒內被同 uid 的程式重用才會漏判（文件已註明）。
 */
const sameIdentity = (rec, now) => {
  if (rec === now) return true;
  const a = psParts(rec), b = psParts(now);
  return !!a && !!b && a[0] === b[0] && a[1] === b[1] && a[2].startsWith(SH_WRAPPER);
};

/**
 * pid 還活著，但那個程序不是當初啟動的服務（pid 被別的程式重用），不能當成服務在執行。
 * now 是 plat.processStart 這時查到的 `{ raw, ms }`：紀錄有 identity（啟動時由同一個來源記下的原值）就直接比對原值；
 * 舊狀態檔沒有 identity，退回「程序比紀錄的啟動時間晚出現」加容差的判斷。查不到（now 為 null）時保守視為沒重用。
 */
export const pidReused = (proc, now) => {
  if (!now) return false;
  // 舊版可能記下 exec 途中的 `lstart|uid|(bash)`，那種比對不出結果，當成沒有身分紀錄
  if (typeof proc.identity === 'string' && !/\|\([^)|]*\)$/.test(proc.identity)) return !sameIdentity(proc.identity, now.raw);
  return Number.isFinite(now.ms) && Number.isFinite(proc.startedAt) && now.ms > proc.startedAt + START_TOLERANCE_MS;
};
