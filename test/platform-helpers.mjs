// 測試用的假外部指令（orca 等）：POSIX 寫成 shebang 的可執行檔；Windows 沒有 shebang，改寫 .js 加上 .cmd 包裝（devhub 對非 .exe 的指令本來就經 cmd.exe，與 npm 安裝的 .cmd shim 同路徑）。
import fs from 'node:fs';
import assert from 'node:assert/strict';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * 寫出假指令並回傳可交給 ORCA_CLI_COMMAND 之類設定的路徑。
 * @param {string} file 目標路徑（不含副檔名）
 * @param {string} content 以 `#!/usr/bin/env node` 開頭的 CommonJS 腳本
 * @returns {string} POSIX 為 file；Windows 為 file.cmd
 */
export function writeFakeBin(file, content) {
  if (process.platform !== 'win32') { fs.writeFileSync(file, content, { mode: 0o755 }); return file; }
  fs.writeFileSync(`${file}.js`, content.replace(/^#!.*\n/, ''));
  fs.writeFileSync(`${file}.cmd`, `@"${process.execPath}" "${file}.js" %*\r\n`);
  return `${file}.cmd`;
}

/** 檔案權限斷言：Windows 沒有 POSIX mode 位元（權限由 icacls 設定，見 platform.test），只在 POSIX 檢查。 */
export function assertMode(actual, expected) {
  if (process.platform !== 'win32') assert.equal(actual, expected);
}

/** 服務指令：先把環境變數傾印到 out 檔再執行 cmd；POSIX 用 exec 讓 cmd 取代 shell（程序群組只有一個 leader），cmd.exe 沒有 exec，改用 &&。 */
export function dumpEnvThen(out, cmd) {
  const dump = `node "${path.join(ROOT, 'test/testdata/dumpenv.mjs')}" "${out}"`;
  return process.platform === 'win32' ? `${dump} && ${cmd}` : `${dump}; exec ${cmd}`;
}

/**
 * 取 n 個互不相同、目前可綁定的 port。刻意避開臨時 port 範圍（Linux 32768 起、macOS／Windows 49152 起）：
 * listen(0) 拿到的號碼放掉後，可能又發給並行測試的 listener 或對外連線。
 * @param {number} n
 * @returns {Promise<number[]>}
 */
export async function freePorts(n) {
  const ports = new Set();
  while (ports.size < n) {
    const p = 20_000 + Math.floor(Math.random() * 12_000);
    if (await new Promise((r) => { const s = net.createServer().once('error', () => r(false)).listen(p, '127.0.0.1', () => s.close(() => r(true))); })) ports.add(p);
  }
  return [...ports];
}
