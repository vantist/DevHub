// 介面資產來源（零依賴）：伺服器從「目前已安裝、核心相容的最新版本目錄」提供 index.html 與前端檔案，
// plugin 更新（新版本目錄出現在舊目錄旁）後不必重啟，頁面重新整理即換新；核心不相容就維持執行期複本，並回報「需要重啟」。
// 候選目錄＝來源目錄本身，加上（非 git clone 時）它的同層目錄：Claude Code 的 plugin 快取以版本號分資料夾（.../devhub/devhub/<version>/）。
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { compareSemver } from './serverctl.mjs';
import { readRelease } from './release.mjs';
import { ADMIN_ASSETS } from './lib.mjs';

/** 候選目錄的重新掃描間隔：每個頁面請求都掃一次同層目錄沒有必要。 */
export const ASSET_TTL_MS = 3000;
/** 介面資產：index.html 加上 ADMIN_ASSETS 列的檔案（相對路徑）。 */
export const ASSET_FILES = ['index.html', ...new Set(Object.values(ADMIN_ASSETS).map(([f]) => f))].sort();

/**
 * 介面檔案在新版目錄結構（src/ui/）的位置：index.html、前端模組在 src/ui/，ui/ 下的整個搬進 src/ui/，圖示在 src/ui/assets/。
 * ADMIN_ASSETS 與 ASSET_FILES 的相對路徑是舊結構；讀檔、雜湊時兩個位置都認，這樣新舊版本目錄互相掃描都找得到介面。
 */
export const altAssetPath = (rel) => (/^(icon\.svg|apple-touch-icon\.png)$/.test(rel) ? `src/ui/assets/${rel}` : rel.startsWith('ui/') ? `src/${rel}` : `src/ui/${rel}`);
/** 目錄內介面檔案的實際路徑：先找 rel，沒有就找新位置；都沒有回傳 rel 的路徑（讓呼叫端得到一致的 ENOENT）。 */
export function assetPath(root, rel) {
  const a = path.join(root, ...rel.split('/'));
  if (fs.existsSync(a)) return a;
  const b = path.join(root, ...altAssetPath(rel).split('/'));
  return fs.existsSync(b) ? b : a;
}

function inspectDir(dir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    if (pkg.name !== 'devhub' || !pkg.version || !fs.existsSync(assetPath(dir, 'index.html'))) return null;
    return { root: dir, version: pkg.version, coreVersion: readRelease(dir).coreVersion };
  } catch { return null; }
}

/** 一組介面檔案的短雜湊（頁面用它判斷「我載入的是不是現在這版」）；缺檔略過。 */
export function hashAssets(root) {
  const h = createHash('sha256');
  for (const f of ASSET_FILES) { try { h.update(`${f}\0${createHash('sha256').update(fs.readFileSync(assetPath(root, f))).digest('hex')}\n`); } catch { /* 缺檔：雜湊不含它 */ } }
  return h.digest('hex').slice(0, 8);
}

/**
 * @param {{runtimeRoot:string, sourceRoot:string, version:string, coreVersion:number|null, now?:()=>number}} o 執行中伺服器的資訊
 * @returns {{current():{root:string, version:string, hash:string, installed:{root:string, version:string, coreVersion:number|null}|null}, read(rel:string):Buffer}}
 */
export function createAssets({ runtimeRoot, sourceRoot, version, coreVersion, now = Date.now }) {
  let cache = null, at = -Infinity;
  const dirs = () => {
    const out = [sourceRoot];
    if (!fs.existsSync(path.join(sourceRoot, '.git'))) {
      const parent = path.dirname(sourceRoot);
      try { for (const e of fs.readdirSync(parent, { withFileTypes: true })) if (e.isDirectory()) out.push(path.join(parent, e.name)); } catch { /* 沒有同層目錄：只剩來源本身 */ }
    }
    return [...new Set(out)];
  };
  function scan() {
    // 只考慮不舊於執行中版本的目錄：絕不讓介面倒退
    const found = dirs().map(inspectDir).filter((x) => x && (compareSemver(x.version, version) ?? -1) >= 0);
    const best = (list) => list.reduce((a, b) => (!a || (compareSemver(b.version, a.version) ?? 0) > 0 ? b : a), null); // 同版本取先出現者（來源目錄優先）
    const installed = best(found), usable = best(found.filter((x) => coreVersion != null && x.coreVersion === coreVersion));
    const root = usable?.root ?? runtimeRoot;
    return { root, version: usable?.version ?? version, hash: hashAssets(root), installed };
  }
  const current = () => { if (!cache || now() - at >= ASSET_TTL_MS) { cache = scan(); at = now(); } return cache; };
  /** 讀一個介面檔案：先讀選中的目錄，讀不到（例如舊版目錄剛被清掉）退回執行期複本。 */
  const read = (rel) => { try { return fs.readFileSync(assetPath(current().root, rel)); } catch { return fs.readFileSync(assetPath(runtimeRoot, rel)); } };
  return { current, read };
}
