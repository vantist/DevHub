// 專案根目錄的單一來源（零依賴）：從本檔所在位置往上找 package.json（name 為 devhub）。
// 不寫死「往上幾層」，所以檔案搬到子目錄也不必改；執行期複本也複製了 package.json，同樣適用。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 從 startDir 往上找 devhub 專案根（含 name 為 devhub 的 package.json）；找不到回傳 startDir。 */
export function findRoot(startDir) {
  for (let d = startDir; ; d = path.dirname(d)) {
    try { if (JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')).name === 'devhub') return d; } catch { /* 沒有或不是 devhub：繼續往上 */ }
    if (path.dirname(d) === d) return startDir;
  }
}

/** 專案根目錄（source 或執行期複本的根）。 */
export const ROOT = findRoot(path.dirname(fileURLToPath(import.meta.url)));
