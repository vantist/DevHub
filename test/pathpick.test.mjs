import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { pickFile, pickFolder, pickInRoot, relInside, toFieldPath, revealPath, DialogUnavailable, OutsideRoot } from '../src/server/pathpick.mjs';
import { createPlatform } from '../src/shared/platform.mjs';
import { ensureConfig } from '../src/shared/config.mjs';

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
  const example = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'config', 'services.example.json');
  const dir = tmp(), w = path.join(dir, 'win.json'), x = path.join(dir, 'posix.json');
  assert.deepEqual(ensureConfig({ file: w, example, p: plat('win32') }), { created: true });
  const cfg = JSON.parse(fs.readFileSync(w, 'utf8'));
  assert.equal(cfg.proxy.cfEnvFile, undefined); assert.equal(cfg.proxy.certDir, undefined); assert.ok(cfg.services);
  ensureConfig({ file: x, example, p: plat('linux') });
  assert.equal(JSON.parse(fs.readFileSync(x, 'utf8')).proxy.certDir, '~/.config/devhub/certs');
  assert.deepEqual(ensureConfig({ file: x, example, p: plat('linux') }), { created: false });
});

test('選資料夾：三平台各用原生資料夾對話框，起始於最近的既有目錄，取消回 null，結尾分隔符去掉', async () => {
  const dir = tmp(), start = path.join(dir, 'nope', 'sub'), seen = [];
  const exec = (out) => async (cmd, args, o) => { seen.push({ cmd, args, env: o.env }); return { stdout: out }; };
  assert.equal(await pickFolder({ start, title: 'T', p: plat('darwin'), exec: exec('/Users/u/proj/src/\n') }), '/Users/u/proj/src');
  assert.equal(seen[0].cmd, 'osascript'); assert.ok(seen[0].args.some((a) => a.includes('choose folder'))); assert.deepEqual(seen[0].args.slice(-2), ['T', dir]);
  assert.equal(await pickFolder({ start, title: 'T', p: plat('win32'), exec: exec('\uFEFFC:\\Users\\u\\proj') }), 'C:\\Users\\u\\proj');
  assert.equal(seen[1].cmd, 'powershell.exe'); assert.ok(seen[1].args.at(-1).includes('FolderBrowserDialog')); assert.equal(seen[1].env.DEVHUB_PICK_DIR, dir);
  assert.equal(await pickFolder({ start, title: 'T', p: plat('linux'), exec: exec('/home/u/proj/\n') }), '/home/u/proj');
  assert.ok(seen[2].args.includes('--directory'));
  assert.equal(await pickFolder({ start, title: 'T', p: plat('darwin'), exec: exec('/\n') }), '/'); // 根目錄本身不被截掉
  const cancel = async () => { throw Object.assign(new Error('x'), { stderr: 'User canceled. (-128)' }); };
  assert.equal(await pickFolder({ start, title: 'T', p: plat('darwin'), exec: cancel }), null);
  const calls = [];
  await assert.rejects(pickFolder({ start, title: 'T', p: plat('linux'), exec: async (cmd) => { calls.push(cmd); throw Object.assign(new Error('x'), { code: 'ENOENT' }); } }), DialogUnavailable);
  assert.deepEqual(calls, ['zenity', 'kdialog']);
});

test('選檔：start 以分隔符結尾視為目錄（不預填檔名）', async () => {
  const dir = tmp(), seen = [];
  await pickFile({ start: dir + path.sep, title: 'T', p: plat('linux'), exec: async (cmd, args) => { seen.push(args); return { stdout: '/x/y' }; } });
  assert.equal(seen[0].at(-1), dir + path.sep);
});

test('相對路徑換算：只接受專案內（root 以 symlink 別名出現也算）的路徑，輸出一律正斜線', () => {
  const root = tmp(), outside = tmp();
  fs.mkdirSync(path.join(root, 'src', 'Api'), { recursive: true });
  assert.equal(relInside(root, path.join(root, 'src', 'Api')), 'src/Api');
  assert.equal(relInside(root, root), '');
  assert.equal(relInside(root, path.join(root, 'new', 'file.env')), 'new/file.env'); // 尚未存在的新檔名
  assert.throws(() => relInside(root, outside), OutsideRoot);
  assert.throws(() => relInside(root, path.join(root, '..', 'x')), OutsideRoot);
  assert.throws(() => relInside(root, path.dirname(root)), OutsideRoot);
  const alias = path.join(outside, 'alias'); fs.symlinkSync(root, alias, 'dir'); // root 的 symlink 別名與真實路徑都算專案內
  assert.equal(relInside(alias, path.join(root, 'src')), 'src');
  assert.equal(relInside(root, path.join(alias, 'src', 'Api')), 'src/Api');
});

test('欄位路徑：copy 相對服務工作目錄，工作目錄之外退回 / 開頭（相對專案根目錄）', () => {
  assert.equal(toFieldPath('src/Api/.env', ''), 'src/Api/.env');
  assert.equal(toFieldPath('src/Api/.env', 'src/Api'), '.env');
  assert.equal(toFieldPath('src/Api/appsettings/a.json', 'src/Api/'), 'appsettings/a.json');
  assert.equal(toFieldPath('src/Api', 'src/Api'), '.');
  assert.equal(toFieldPath('src/Apix/.env', 'src/Api'), '/src/Apix/.env'); // 不是同一個目錄前綴
  assert.equal(toFieldPath('docs/a.md', 'src/Api'), '/docs/a.md');
});

test('專案內選路徑：對話框起始於專案根目錄、選到專案外拒絕、取消回 cancelled、依欄位換算', async () => {
  const root = tmp(); fs.mkdirSync(path.join(root, 'src', 'Api'), { recursive: true });
  const seen = [], pick = (out, p = plat('darwin')) => ({ p, exec: async (cmd, args) => { seen.push(args); return { stdout: `${out}\n` }; } });
  assert.deepEqual(await pickInRoot({ root, mode: 'dir', pick: pick(path.join(root, 'src', 'Api') + '/') }), { path: 'src/Api' });
  assert.equal(seen[0].at(-1), root); // 資料夾對話框起始於專案根目錄
  assert.deepEqual(await pickInRoot({ root, mode: 'file', base: 'src/Api', pick: pick(path.join(root, 'src', 'Api', '.env')) }), { path: '.env' });
  assert.deepEqual(await pickInRoot({ root, mode: 'dir', current: 'src/Api', pick: pick(path.join(root, 'src')) }), { path: 'src' });
  assert.equal(seen[2].at(-1), path.join(root, 'src', 'Api')); // 現值在專案內就從它開始
  await pickInRoot({ root, mode: 'dir', current: '../..', pick: pick(root) });
  assert.equal(seen[3].at(-1), root); // 含 .. 的現值不採用
  await pickInRoot({ root, mode: 'dir', base: 'src/Api', current: '/src', pick: pick(root) });
  assert.equal(seen[4].at(-1), path.join(root, 'src')); // / 開頭＝相對專案根目錄
  await assert.rejects(pickInRoot({ root, mode: 'dir', pick: pick(tmp()) }), OutsideRoot);
  assert.deepEqual(await pickInRoot({ root, mode: 'file', pick: { p: plat('darwin'), exec: async () => { throw Object.assign(new Error('x'), { stderr: '(-128)' }); } } }), { cancelled: true });
  await assert.rejects(pickInRoot({ root, mode: 'file', pick: { p: plat('linux'), exec: async () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }); } } }), DialogUnavailable);
});

test('沒有專案可依據時（root 為 null）回傳絕對路徑，不限範圍', async () => {
  const other = tmp();
  assert.deepEqual(await pickInRoot({ root: null, mode: 'file', pick: { p: plat('linux'), exec: async () => ({ stdout: path.join(other, 'compose.yml') }) } }), { path: path.join(other, 'compose.yml') });
});

test('選檔：start 是既有目錄（沒有結尾分隔符，例如家目錄 fallback）也當目錄，不把目錄名稱當預設檔名', async () => {
  const dir = tmp(), seen = [];
  const exec = async (cmd, args) => { seen.push({ cmd, args }); return { stdout: '/x/y' }; };
  await pickFile({ start: dir, title: 'T', p: plat('linux'), exec });
  assert.equal(seen[0].args.at(-1), dir + path.sep);
  await pickFile({ start: dir, title: 'T', p: plat('darwin'), exec });
  assert.deepEqual(seen[1].args.slice(-2), [dir, '']); // 預設位置是 dir 本身、預設檔名空白
});
