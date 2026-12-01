import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { pickFile, revealPath, DialogUnavailable } from '../pathpick.mjs';
import { createPlatform } from '../platform.mjs';
import { ensureConfig } from '../config.mjs';

const plat = (platform) => createPlatform({ platform, home: os.homedir(), env: { APPDATA: 'C:\\Users\\u\\AppData\\Roaming' }, execFileSync: () => {} });
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-pick-')));

test('選檔：三平台各用原生對話框，起始位置用最近的既有目錄，路徑與標題只當參數／環境變數傳入', async () => {
  const dir = tmp(), start = path.join(dir, 'nope', 'duckdns.env'), seen = [];
  const exec = (out) => async (cmd, args, o) => { seen.push({ cmd, args, env: o.env }); return { stdout: out }; };
  assert.equal(await pickFile({ start, title: 'T', p: plat('darwin'), exec: exec('/Users/u/a.env\n') }), '/Users/u/a.env');
  assert.equal(seen[0].cmd, 'osascript'); assert.deepEqual(seen[0].args.slice(-3), ['T', dir, 'duckdns.env']);
  assert.equal(await pickFile({ start, title: 'T', p: plat('win32'), exec: exec('\uFEFFC:\\Users\\u\\a.env') }), 'C:\\Users\\u\\a.env'); // 去掉 BOM
  assert.equal(seen[1].cmd, 'powershell.exe'); assert.ok(seen[1].args.includes('-STA')); assert.equal(seen[1].env.DEVHUB_PICK_DIR, dir); assert.equal(seen[1].env.DEVHUB_PICK_NAME, 'duckdns.env');
  assert.equal(await pickFile({ start, title: 'T', p: plat('linux'), exec: exec('/home/u/a.env\n') }), '/home/u/a.env');
  assert.equal(seen[2].cmd, 'zenity');
});

test('選檔：取消回 null；找不到對話框程式丟 DialogUnavailable（Linux 先 zenity 再 kdialog）', async () => {
  const start = path.join(tmp(), 'x.env');
  const fail = (e) => async () => { throw Object.assign(new Error('x'), e); };
  assert.equal(await pickFile({ start, title: 'T', p: plat('darwin'), exec: fail({ stderr: 'execution error: User canceled. (-128)' }) }), null);
  assert.equal(await pickFile({ start, title: 'T', p: plat('linux'), exec: fail({ code: 1, stderr: '' }) }), null);
  assert.equal(await pickFile({ start, title: 'T', p: plat('win32'), exec: async () => ({ stdout: '' }) }), null);
  const calls = [];
  await assert.rejects(pickFile({ start, title: 'T', p: plat('linux'), exec: async (cmd) => { calls.push(cmd); throw Object.assign(new Error('x'), { code: 'ENOENT' }); } }), DialogUnavailable);
  assert.deepEqual(calls, ['zenity', 'kdialog']);
});

/** 假的 spawn：記錄指令並觸發 spawn 事件。 */
const fakeSpawn = (log) => (cmd, args, opts) => { log.push({ cmd, args, opts }); const e = new EventEmitter(); e.unref = () => {}; queueMicrotask(() => e.emit('spawn')); return e; };

test('在檔案管理員顯示：檔案存在就選取該檔（macOS／Windows），Linux 與不存在的路徑開最近的既有目錄', async () => {
  const dir = tmp(), file = path.join(dir, 'duckdns.env'); fs.writeFileSync(file, 'X=1\n');
  const log = [];
  assert.deepEqual(await revealPath(file, { p: plat('darwin'), spawnFn: fakeSpawn(log) }), { opened: file, selected: true });
  assert.deepEqual([log[0].cmd, log[0].args], ['open', ['-R', file]]);
  await revealPath(file, { p: plat('win32'), spawnFn: fakeSpawn(log) });
  assert.equal(log[1].cmd, 'explorer.exe'); assert.deepEqual(log[1].args, [`/select,"${file}"`]); assert.equal(log[1].opts.windowsVerbatimArguments, true);
  assert.deepEqual(await revealPath(file, { p: plat('linux'), spawnFn: fakeSpawn(log) }), { opened: dir, selected: false });
  assert.deepEqual([log[2].cmd, log[2].args], ['xdg-open', [dir]]);
  const missing = path.join(dir, 'a', 'b', 'certs'); // 目錄尚未建立：退到最近的既有目錄
  assert.deepEqual(await revealPath(missing, { p: plat('darwin'), spawnFn: fakeSpawn(log) }), { opened: dir, selected: false });
});

test('在檔案管理員顯示：程式不存在時明確回報', async () => {
  const spawnFn = () => { const e = new EventEmitter(); e.unref = () => {}; queueMicrotask(() => e.emit('error', Object.assign(new Error('x'), { code: 'ENOENT' }))); return e; };
  await assert.rejects(revealPath(tmp(), { p: plat('linux'), spawnFn }), DialogUnavailable);
});

test('新建設定檔：Windows 不寫死 ~/.config/devhub 的 env 檔與憑證目錄（改用 %APPDATA%\\devhub 預設），POSIX 照舊複製範例', () => {
  const example = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'services.example.json');
  const dir = tmp(), w = path.join(dir, 'win.json'), x = path.join(dir, 'posix.json');
  assert.deepEqual(ensureConfig({ file: w, example, p: plat('win32') }), { created: true });
  const cfg = JSON.parse(fs.readFileSync(w, 'utf8'));
  assert.equal(cfg.proxy.cfEnvFile, undefined); assert.equal(cfg.proxy.certDir, undefined); assert.ok(cfg.services);
  ensureConfig({ file: x, example, p: plat('linux') });
  assert.equal(JSON.parse(fs.readFileSync(x, 'utf8')).proxy.certDir, '~/.config/devhub/certs');
  assert.deepEqual(ensureConfig({ file: x, example, p: plat('linux') }), { created: false });
});
