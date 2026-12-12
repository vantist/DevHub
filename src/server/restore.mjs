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
