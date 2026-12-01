// 介面「立即重啟 devhub 伺服器」失敗時：解除防重入鎖、把原因寫進 server.log／稽核紀錄、經 GET /api/server 回報給介面（不再永遠卡在「正在重啟中」）。
// 實際啟動 devhub（暫存 DEVHUB_CONFIG、空閒 port，只停自己的程序），並讓重啟用的 CLI 立刻失敗。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { waitFor } from './wait.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const raw = (port, method, p, body) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path: p, method, headers: { 'content-type': 'application/json', 'x-devhub': '1' } }, (res) => {
    let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => { let json = null; try { json = JSON.parse(b); } catch { /* 非 JSON */ } resolve({ status: res.statusCode, json }); });
  });
  req.on('error', reject); req.end(body === undefined ? undefined : JSON.stringify(body));
});

test('重啟程序失敗：鎖解除、server.log 與稽核紀錄有原因、/api/server 回報 failed，之後可再按', async (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-rf-'))), port = await freePort();
  // 假的來源目錄：重啟用的 CLI 印出原因就以 1 結束（模擬沒有 npm 等環境問題）
  const fake = path.join(dir, 'fake'); fs.mkdirSync(path.join(fake, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(fake, 'bin', 'devhub.mjs'), "console.error('找不到 npm（模擬）'); process.exit(1);\n");
  const config = path.join(dir, 'services.json'); fs.writeFileSync(config, JSON.stringify({ services: {} }));
  const env = { ...process.env, HOME: dir, USERPROFILE: dir, DEVHUB_PROXY: 'off', DEVHUB_CONFIG: config, DEVHUB_STATE_DIR: path.join(dir, 'state'), DEVHUB_PORT: String(port), DEVHUB_SOURCE_ROOT: fake, ORCA_CLI_COMMAND: 'false' };
  const child = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  t.after(async () => {
    child.kill(); await new Promise((r) => (child.exitCode !== null ? r() : child.once('exit', r)));
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* Windows 上檔案可能仍被剛結束的程序占用；暫存目錄留給系統清理 */ }
  });
  await waitFor(() => raw(port, 'GET', '/api/server'), { what: 'devhub 啟動' });
  // 讓這個實例看起來是由 devhub server 啟動的（restart API 只接受有對應 server.json 的實例）
  fs.writeFileSync(path.join(dir, 'server.json'), JSON.stringify({ pid: child.pid, root: ROOT, version: '0.0.0', startedAt: Date.now() }));

  const tl = []; const t0 = Date.now();
  const tick = setInterval(() => { try { const sz = fs.statSync(path.join(dir, 'server.log')).size; let pr = ''; if (process.platform === 'win32') { try { pr = execFileSync('tasklist', ['/FI', 'IMAGENAME eq cmd.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8', timeout: 5000 }).replace(/"/g, '').split('\n').map((l) => l.split(',')[1]).filter(Boolean).join(' '); } catch (e) { pr = 'ERR'; } } tl.push(`${Date.now() - t0}ms size=${sz} cmd=[${pr}]`); } catch (e) { tl.push(`${Date.now() - t0}ms ${e.message}`); } }, 250);
  t.after(() => clearInterval(tick));
  const r1 = await raw(port, 'POST', '/api/server/restart', {});
  assert.equal(r1.status, 202);
  const failed = await waitFor(async () => { const s = (await raw(port, 'GET', '/api/server')).json; return s.restart?.state === 'failed' ? s : null; }, { what: '回報重啟失敗', timeout: 60_000 });
  const logTxt = () => { try { return fs.readFileSync(path.join(dir, 'server.log'), 'utf8'); } catch (e) { return `（讀不到：${e.message}）`; } };
  assert.match(failed.restart.error, /找不到 npm（模擬）/, `timeline:\n${tl.join('\n')}\nserver.log:\n${logTxt()}`);
  assert.match(fs.readFileSync(path.join(dir, 'server.log'), 'utf8'), /重啟 devhub 伺服器失敗：找不到 npm（模擬）/);
  const audit = (await raw(port, 'GET', '/api/audit?limit=20')).json.entries.filter((e) => e.action === 'server.restart');
  assert.ok(audit.some((e) => e.result === 'fail' && /找不到 npm/.test(e.error)), '稽核紀錄有失敗原因');
  const r2 = await raw(port, 'POST', '/api/server/restart', {});
  assert.equal(r2.status, 202, '失敗後鎖已解除，可以再試');
});
