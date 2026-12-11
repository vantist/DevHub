// npm 一鍵安裝器（packages/installer）：偵測、指令組裝、流程；以假的 PATH 與 spawn 測試，不實際執行任何安裝。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { AGENTS, commandsFor, findCli, parseArgs, plan, spawnSpec, main } from '../packages/installer/src/installer.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PKG_DIR = path.join(ROOT, 'packages', 'installer');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

/** 建一個只含指定 CLI 的 PATH 目錄（POSIX 用空檔，findCli 只看是否為檔案）。 */
function fakePath(names, { win = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-installer-'));
  for (const n of names) fs.writeFileSync(path.join(dir, win ? `${n}.cmd` : n), '');
  return dir;
}

/** 記錄呼叫並回傳指定 exit code 的假 spawn。 */
function fakeSpawn(codes = {}) {
  const calls = [];
  const fn = (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    const child = new EventEmitter();
    const key = `${path.basename(cmd)} ${args.join(' ')}`;
    setImmediate(() => child.emit('close', codes[key] ?? 0));
    return child;
  };
  return { fn, calls };
}

const run = async (argv, { names = [], codes } = {}) => {
  const dir = fakePath(names), out = [], sp = fakeSpawn(codes);
  const code = await main(argv, { env: { PATH: dir }, platform: 'linux', spawnFn: sp.fn, log: (s) => out.push(s) });
  fs.rmSync(dir, { recursive: true, force: true });
  return { code, out: out.join('\n'), calls: sp.calls.map((c) => `${path.basename(c.cmd)} ${c.args.join(' ')}`) };
};

test('指令與 docs/agents.md 的官方安裝、更新、移除指令一致', () => {
  const doc = read('docs/agents.md');
  for (const g of AGENTS) {
    for (const action of ['install', 'update', 'uninstall']) {
      for (const args of commandsFor(g.id, action)) assert.ok(doc.includes(`\`${[g.cli, ...args].join(' ')}\``) || (g.id === 'agy' && action === 'update'), `${g.cli} ${args.join(' ')} 不在 docs/agents.md`);
    }
  }
  assert.deepEqual(commandsFor('claude', 'install'), [['plugin', 'marketplace', 'add', 'vantist/DevHub'], ['plugin', 'install', 'devhub@devhub']]);
  assert.deepEqual(commandsFor('agy', 'update'), commandsFor('agy', 'install'));
  assert.throws(() => commandsFor('cursor', 'install'), /unknown/);
});

test('orca 要指定 --orca 才處理；Linux 找 orca-ide；需要核准時說明', async () => {
  const skipped = await run(['install'], { names: ['claude', 'orca-ide'] });
  assert.ok(!skipped.calls.some((c) => c.startsWith('orca')));
  const ok = await run(['install', '--orca'], { names: ['orca-ide', 'orca'] });
  assert.equal(ok.code, 0);
  assert.deepEqual(ok.calls, ['orca-ide plugin install vantist/DevHub']);
  assert.match(ok.out, /status bar/);
  const approve = await run(['update', '--orca'], { names: ['orca-ide'], codes: { 'orca-ide plugin update vantist.devhub': 3 } });
  assert.equal(approve.code, 1);
  assert.match(approve.out, /needs your approval/);
});

test('parseArgs：預設 install、agent flag、dry-run、錯誤參數', () => {
  assert.deepEqual(parseArgs([]), { action: 'install', agents: [], dryRun: false, help: false });
  assert.deepEqual(parseArgs(['update', '--codex', '--claude', '--codex', '--dry-run']), { action: 'update', agents: ['codex', 'claude'], dryRun: true, help: false });
  assert.equal(parseArgs(['-h']).help, true);
  assert.throws(() => parseArgs(['--cursor']), /unknown argument: --cursor/);
  assert.throws(() => parseArgs(['install', 'update']), /unknown argument: update/);
  assert.throws(() => parseArgs(['--claude=1']), /unknown argument/);
});

test('findCli 只看 PATH；Windows 依序找 .exe、.cmd，PATH 鍵名不分大小寫', () => {
  const dir = fakePath(['claude']);
  assert.equal(findCli('claude', { env: { PATH: dir }, platform: 'linux' }), path.join(dir, 'claude'));
  assert.equal(findCli('codex', { env: { PATH: dir }, platform: 'linux' }), null);
  assert.equal(findCli('claude', { env: { PATH: '' }, platform: 'linux' }), null);
  fs.mkdirSync(path.join(dir, 'agy')); // 同名目錄不算
  assert.equal(findCli('agy', { env: { PATH: dir }, platform: 'linux' }), null);
  fs.rmSync(dir, { recursive: true, force: true });
  if (process.platform === 'win32') {
    const w = fakePath(['codex'], { win: true });
    assert.equal(findCli('codex', { env: { Path: w }, platform: 'win32' }), path.join(w, 'codex.cmd'));
    fs.rmSync(w, { recursive: true, force: true });
  }
});

test('plan：未指定時涵蓋全部 agent，沒偵測到的 cli 為 null；指定時只含指定的', () => {
  const dir = fakePath(['codex']);
  const all = plan({ action: 'install', env: { PATH: dir }, platform: 'linux' });
  assert.deepEqual(all.map((p) => [p.id, !!p.cli, p.requested]), [['claude', false, false], ['codex', true, false], ['agy', false, false]]);
  const only = plan({ action: 'uninstall', agents: ['agy'], env: { PATH: dir }, platform: 'linux' });
  assert.deepEqual(only.map((p) => [p.id, p.cli, p.requested, p.steps]), [['agy', null, true, [['plugin', 'uninstall', 'devhub']]]]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('spawnSpec：一般執行檔不經 shell；Windows .cmd 經 cmd.exe 並擋特殊字元', () => {
  assert.deepEqual(spawnSpec('/usr/bin/claude', ['plugin', 'install', 'devhub@devhub'], 'linux'), { cmd: '/usr/bin/claude', args: ['plugin', 'install', 'devhub@devhub'], shell: false });
  assert.deepEqual(spawnSpec('C:\\Program Files\\nodejs\\codex.cmd', ['plugin', 'add', 'devhub@devhub'], 'win32'), { cmd: '"C:\\Program Files\\nodejs\\codex.cmd" plugin add devhub@devhub', args: [], shell: true });
  assert.equal(spawnSpec('C:\\bin\\agy.exe', ['plugin'], 'win32').shell, false);
  assert.throws(() => spawnSpec('C:\\x\\a.cmd', ['a&b'], 'win32'), /metacharacters/);
});

test('install：只對偵測到的 agent 依序執行官方指令，沒偵測到的略過並提示', async () => {
  const r = await run(['install'], { names: ['claude', 'agy'] });
  assert.equal(r.code, 0);
  assert.deepEqual(r.calls, ['claude plugin marketplace add vantist/DevHub', 'claude plugin install devhub@devhub', 'agy plugin install https://github.com/vantist/DevHub']);
  assert.match(r.out, /Codex: `codex` not found on PATH, skipped/);
  assert.match(r.out, /\/devhub:start/);
});

test('--dry-run 只印指令不執行', async () => {
  const r = await run(['update', '--dry-run'], { names: ['claude', 'codex', 'agy'] });
  assert.equal(r.code, 0);
  assert.deepEqual(r.calls, []);
  for (const s of ['$ claude plugin marketplace update devhub', '$ claude plugin update devhub@devhub', '$ codex plugin marketplace upgrade devhub', '$ codex plugin add devhub@devhub', '$ agy plugin install https://github.com/vantist/DevHub']) assert.ok(r.out.includes(s), s);
});

test('指定 agent：只跑指定的；指定的沒偵測到回傳 1', async () => {
  const r = await run(['uninstall', '--codex'], { names: ['claude', 'codex'] });
  assert.equal(r.code, 0);
  assert.deepEqual(r.calls, ['codex plugin remove devhub@devhub', 'codex plugin marketplace remove devhub']);
  const miss = await run(['--agy', '--claude'], { names: ['claude'] });
  assert.equal(miss.code, 1);
  assert.deepEqual(miss.calls, ['claude plugin marketplace add vantist/DevHub', 'claude plugin install devhub@devhub']);
  assert.match(miss.out, /Antigravity: `agy` not found/);
});

test('某步驟失敗：跳過該 agent 剩餘步驟，其他 agent 照跑，回傳 1', async () => {
  const r = await run([], { names: ['claude', 'codex'], codes: { 'claude plugin marketplace add vantist/DevHub': 1 } });
  assert.equal(r.code, 1);
  assert.deepEqual(r.calls, ['claude plugin marketplace add vantist/DevHub', 'codex plugin marketplace add vantist/DevHub', 'codex plugin add devhub@devhub']);
  assert.match(r.out, /Claude Code: command failed \(exit 1\)/);
  assert.doesNotMatch(r.out, /Done\./);
});

test('沒有任何 agent CLI 回傳 1；錯誤參數回傳 2；--help 回傳 0', async () => {
  const none = await run([]);
  assert.equal(none.code, 1);
  assert.match(none.out, /No agent CLI found/);
  assert.equal((await run(['--bogus'])).code, 2);
  const h = await run(['--help']);
  assert.equal(h.code, 0);
  assert.match(h.out, /Usage: npx @vantist\/devhub/);
});

test('npm 套件：版本與 plugin 同步、零依賴、無 install script、bin 可執行', () => {
  const pkg = JSON.parse(read('packages/installer/package.json')), root = JSON.parse(read('package.json'));
  assert.equal(pkg.name, '@vantist/devhub');
  assert.equal(pkg.version, root.version, 'packages/installer/package.json version 需與 package.json 同步');
  for (const k of ['dependencies', 'optionalDependencies', 'peerDependencies']) assert.equal(pkg[k], undefined, k);
  for (const k of ['preinstall', 'install', 'postinstall', 'prepare']) assert.equal(pkg.scripts?.[k], undefined, k);
  assert.equal(pkg.repository.url, 'git+https://github.com/vantist/DevHub.git', 'provenance 要求 repository 與 GitHub repo 一致');
  assert.equal(pkg.repository.directory, 'packages/installer');
  const bins = Object.values(pkg.bin);
  assert.equal(bins.length, 1, 'npx 只有一個 bin 時才不需指定名稱');
  const r = spawnSync(process.execPath, [path.join(PKG_DIR, bins[0]), '--help'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Usage: npx @vantist\/devhub/);
  // 套件只用 Node 內建模組
  for (const f of ['src/installer.mjs', bins[0]]) {
    for (const [, spec] of fs.readFileSync(path.join(PKG_DIR, f), 'utf8').matchAll(/^import .* from '([^']+)'/gm)) assert.ok(spec.startsWith('node:') || spec.startsWith('.'), `${f} import ${spec}`);
  }
});

test('Windows：CLI 路徑含 cmd.exe 特殊字元時算該 agent 失敗，其他 agent 照跑', async () => {
  const bad = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-installer-a&b-')), ok = fakePath(['agy'], { win: true }), out = [], sp = fakeSpawn();
  fs.writeFileSync(path.join(bad, 'claude.cmd'), '');
  const code = await main([], { env: { PATH: [bad, ok].join(path.delimiter) }, platform: 'win32', spawnFn: sp.fn, log: (s) => out.push(s) });
  fs.rmSync(bad, { recursive: true, force: true }); fs.rmSync(ok, { recursive: true, force: true });
  assert.equal(code, 1);
  assert.deepEqual(sp.calls.map((c) => c.cmd), [`${path.join(ok, 'agy.cmd')} plugin install https://github.com/vantist/DevHub`]);
  assert.match(out.join('\n'), /Claude Code: command failed \(exit spawn error\)/);
});
