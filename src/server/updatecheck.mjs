// devhub server 的新版檢查服務：重用 pluginupdate.mjs 的快取與遠端比對（以背景子行程執行 `--refresh`，不阻塞事件迴圈），
// 提供管理介面的 GET/POST /api/update。瀏覽器不連遠端；只提示，不自動更新或重啟。
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { compareSemver } from '../shared/serverctl.mjs';
import { coreDiffers, needsMigration } from '../shared/release.mjs';
import { localInfo, readCache, changesBetween, describeChange, CHANGELOG_FILES, FAIL_NOTICE_AT, CHECK_INTERVAL_MS, GIT_TIMEOUT_MS, UPDATE_CMD } from '../cli/pluginupdate.mjs';

const SELF_DIR = path.dirname(fileURLToPath(import.meta.url));
/** 手動「立即檢查」的最短間隔：避免連點把遠端打爆（自動檢查仍是每小時一次）。 */
export const MANUAL_MIN_GAP_MS = 10_000;
/** 子行程總逾時：git 自己 15 秒，多留一點給啟動。 */
const CHILD_TIMEOUT_MS = GIT_TIMEOUT_MS + 5_000;
/** 錯誤文字再遮一次網址內的帳密（pluginupdate 已遮，這裡是第二道防線）。 */
export const maskCreds = (s) => (s == null ? s : String(s).replace(/\/\/[^/@\s]+@/g, '//'));

/** 預設的檢查執行器：起子行程跑 pluginupdate.mjs --refresh，結果寫進快取；逾時或非 0 離開碼會 reject。 */
export function refreshInChild({ root, env }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(SELF_DIR, '..', 'cli', 'pluginupdate.mjs'), '--refresh', root], { stdio: 'ignore', windowsHide: true, env, timeout: CHILD_TIMEOUT_MS });
    child.on('error', reject);
    child.on('close', (code, sig) => (code === 0 ? resolve() : reject(new Error(sig ? `檢查行程逾時或被中止（${sig}）` : `檢查行程異常結束（${code}）`))));
  });
}

/**
 * @param {{env?: object, root: string, version: string, now?: () => number, refresh?: Function}} o
 *   root：來源根目錄（含 .claude-plugin/plugin.json）；version、coreVersion：執行中伺服器的版本與核心版本；
 *   assets：介面資產來源（assets.mjs），用它得知「已安裝的最新版本」與「介面目前用哪一版」。
 */
export function createUpdateService({ env = process.env, root, version, coreVersion = null, release = { coreVersion }, assets = null, now = Date.now, refresh = refreshInChild }) {
  let inflight = null, procError = null, lastStart = 0;
  const enabled = () => env.DEVHUB_NO_UPDATE_CHECK !== '1';

  /**
   * 從執行中版本到目標版本之間各版的更新內容（新到舊）：已安裝的版本讀本機版本目錄的 CHANGELOG，只在遠端的版本讀背景檢查快取；
   * 瀏覽器與這裡都不連外。任何讀取失敗都只是少一些內容，不影響其他欄位。
   */
  function changesFor(lang, instRoot, instVersion, c, to) {
    const file = CHANGELOG_FILES[lang] ?? CHANGELOG_FILES.zh, key = CHANGELOG_FILES[lang] ? lang : 'zh', out = new Map();
    const add = (md) => { for (const s of changesBetween(md, version, to)) if (!out.has(s.version)) out.set(s.version, s); };
    try { if (instRoot) add(fs.readFileSync(path.join(instRoot, file), 'utf8')); } catch { /* 沒有檔案：只用遠端的 */ }
    try { add(c.remoteChangelog?.[key]); } catch { /* 快取格式不對：略過 */ }
    return [...out.values()].sort((a, b) => compareSemver(b.version, a.version)).map(describeChange);
  }

  function status(lang = 'zh') {
    if (!enabled()) return { enabled: false, local: version, core: coreVersion };
    let info;
    try { info = localInfo(root); } catch (e) { return { enabled: true, supported: false, local: version, error: maskCreds(e.message), checking: false, updateAvailable: false }; }
    const c = readCache(env) ?? {};
    const cur = assets?.current();
    // 已安裝的最高版本（來源目錄，或 plugin 快取裡新出現的版本目錄）；核心不同才需要重啟，其餘介面資產已即時換上
    const inst = cur?.installed ?? { version: info.version, coreVersion: null };
    const restartNeeded = compareSemver(inst.version, version) > 0 && coreDiffers({ coreVersion }, { coreVersion: inst.coreVersion });
    const ahead = !!c.remote && compareSemver(c.remote, version) > 0, covered = ahead && compareSemver(inst.version, c.remote) >= 0;
    const available = ahead && !(covered && !restartNeeded);
    // 更新後要不要重啟：遠端沒宣告核心版本（舊版）視為要重啟
    const target = [inst.version, available ? c.remote : null].filter(Boolean).reduce((a, b) => (compareSemver(b, a) > 0 ? b : a));
    const changes = available || restartNeeded ? changesFor(lang, cur?.installed?.root, inst.version, c, target) : [];
    const restart = !available ? null : covered || coreDiffers(release, c.remoteRelease) ? 'server' : 'none';
    return {
      enabled: true, supported: true, kind: info.isClone ? 'clone' : 'plugin', local: version, remote: c.remote ?? null,
      updateAvailable: available, changes, restart, restartNeeded, migrates: available && needsMigration(release, c.remoteRelease), installed: inst.version, core: coreVersion, ui: cur?.version ?? version,
      // 來源（plugin／clone 目錄）已更新但執行中的伺服器還是舊版：只要重啟
      restartOnly: available && covered,
      checkedAt: c.checkedAt ?? null, failures: c.failures ?? 0, error: maskCreds(procError ?? c.error ?? null), checking: !!inflight,
      showError: !!(procError || (c.failures ?? 0) >= FAIL_NOTICE_AT), // 單次離線不打擾：連續失敗才在頁面顯示
      updateCmd: UPDATE_CMD, intervalMs: CHECK_INTERVAL_MS,
    };
  }

  function run() {
    lastStart = now(); procError = null;
    inflight = refresh({ root, env }).catch((e) => { procError = e.message; }).finally(() => { inflight = null; });
    return inflight;
  }

  /** 自動檢查（計時器呼叫）：快取不到一小時就不連網。 */
  function maybeRefresh() {
    if (!enabled() || inflight) return null;
    const c = readCache(env);
    if (c?.checkedAt && now() - c.checkedAt < CHECK_INTERVAL_MS) return null;
    return run().then(() => status());
  }

  /** 手動檢查：略過每小時節流，但距上次啟動不到 MANUAL_MIN_GAP_MS 就直接回傳現況。 */
  async function check(lang) {
    if (!enabled()) return status(lang);
    if (inflight) { await inflight; return status(lang); }
    if (now() - lastStart < MANUAL_MIN_GAP_MS) return status(lang);
    await run();
    return status(lang);
  }

  return { status, maybeRefresh, check };
}
