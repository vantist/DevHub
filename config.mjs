// 使用者設定的位置與首次建立。設定放在 repo 外（POSIX 預設 ~/.config/devhub/services.json，Windows 為 %APPDATA%\devhub\services.json），repo 只提供範例。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { plat } from './platform.mjs';

/** 展開開頭的 ~。 */
export const expandHome = (p, home = os.homedir()) => plat.expandHome(p, home);

/** 使用者設定檔路徑：環境變數 DEVHUB_CONFIG 優先，否則設定目錄（POSIX ~/.config/devhub、Windows %APPDATA%\devhub）下的 services.json。 */
export function configPath(env = process.env, home = os.homedir(), p = plat) {
  return env.DEVHUB_CONFIG ? path.resolve(expandHome(env.DEVHUB_CONFIG, home)) : p.isWin ? p.path.join(p.configDir(), 'services.json') : path.join(home, '.config/devhub/services.json');
}

/**
 * 設定檔不存在時，從範例複製一份（目錄 700、檔案 600，因為 env 可能放敏感值）；已存在則不動。
 * @returns {{created:boolean}}
 */
export function ensureConfig({ file, example }) {
  if (fs.existsSync(file)) return { created: false };
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  plat.chmod(dir, 0o700); // Windows 上 mode 無效，改以 icacls 限制
  fs.copyFileSync(example, file, fs.constants.COPYFILE_EXCL); // 競態時不覆蓋別人剛建好的檔
  plat.chmod(file, 0o600);
  return { created: true };
}
