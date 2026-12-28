import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildCall } from '../src/cli/mcp.mjs';
import { waitFor } from './wait.mjs';
import { freePorts } from './platform-helpers.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'pipe' });

test('整合：鎖定、清單、別人的鎖要先看訊息才能覆寫解鎖、主 checkout 拒絕、git 真的擋下刪除', async (t) => {
  const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-lockint-'))), main = path.join(tmp, 'repo'), wt = path.join(tmp, 'kit');
  fs.mkdirSync(main);
  git(main, 'init', '-q');
  git(main, 'commit', '-q', '--allow-empty', '-m', 'i');
  git(main, 'worktree', 'add', '-q', wt, '-b', 'kit');
  fs.writeFileSync(path.join(tmp, 'link.sh'), `KIT=${wt}\n`);
  fs.writeFileSync(path.join(tmp, 'services.json'), JSON.stringify({ services: { web: { path: '/web', port: 1, repo: 'x', cmd: `sh ${path.join(tmp, 'link.sh')}` } } }));
  const [port] = await freePorts(1);
  const env = { ...process.env, DEVHUB_URL: `http://127.0.0.1:${port}`, DEVHUB_PORT: String(port), DEVHUB_PROXY: 'off', DEVHUB_CONFIG: path.join(tmp, 'services.json'), DEVHUB_STATE_DIR: path.join(tmp, 'state'), ORCA_CLI_COMMAND: path.join(tmp, 'no-orca'), HOME: tmp, USERPROFILE: tmp };
  const server = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  t.after(() => { server.kill('SIGKILL'); fs.rmSync(tmp, { recursive: true, force: true }); });
  await waitFor(async () => (await fetch(`${env.DEVHUB_URL}/api/locks`).catch(() => null))?.ok, { what: 'devhub 啟動' });

  const cli = (session, ...args) => new Promise((resolve) => {
    const c = spawn(process.execPath, [path.join(ROOT, 'bin/devhub.mjs'), ...args, '--json'], { cwd: tmp, env: { ...env, DEVHUB_SESSION: session, DEVHUB_ACTOR: session } });
    let out = '';
    c.stdout.on('data', (d) => { out += d; });
    c.on('close', (code) => resolve({ code, json: JSON.parse(out) }));
  });

  assert.equal((await cli('a', 'lock', wt)).code, 2); // 沒有 --reason
  const main1 = await cli('a', 'lock', main, '--reason', 'r');
  assert.equal(main1.code, 1);
  assert.match(main1.json.error, /主 checkout 無法鎖定/);

  const before = await cli('a', 'locks');
  assert.deepEqual(before.json.pathRefs.map((r) => [r.service, r.status, r.path]), [['web', 'unlocked', wt]]);
  assert.equal((await cli('a', 'lock', wt, '--reason', '腳本用這份 kit')).code, 0);
  const listed = (await cli('a', 'locks')).json;
  assert.deepEqual([listed.locks[0].path, listed.locks[0].reason, listed.locks[0].by, listed.locks[0].mine], [wt, '腳本用這份 kit', 'agent:a', true]);
  assert.deepEqual(listed.pathRefs, []);
  assert.throws(() => git(main, 'worktree', 'remove', '--force', wt), /locked/);

  const refused = await cli('b', 'unlock', wt);
  assert.equal(refused.code, 5);
  assert.match(refused.json.error, /原因：腳本用這份 kit；建立者：agent:a；時間：.*問使用者/);
  assert.equal(refused.json.lock.by, 'agent:a');
  assert.equal((await cli('b', 'lock', wt, '--reason', '蓋掉')).code, 5);
  const renamed = await cli('a', 'lock', wt, '--reason', '新原因'); // 自己的鎖改原因
  assert.deepEqual([renamed.code, renamed.json.lock.reason], [0, '新原因']);
  assert.throws(() => git(main, 'worktree', 'remove', '--force', wt), /locked/);
  const forced = await cli('b', 'unlock', wt, '--override');
  assert.deepEqual([forced.code, forced.json.released], [0, true]);
  assert.equal((await cli('b', 'unlock', wt)).json.released, false);

  // 其他工具上的鎖：同樣要覆寫；目錄被刪掉仍解得開
  git(main, 'worktree', 'lock', '--reason', 'claude agent', wt);
  assert.equal((await cli('a', 'unlock', wt)).code, 5);
  fs.rmSync(wt, { recursive: true });
  assert.equal((await cli('a', 'unlock', wt, '--override')).code, 0);
});

test('MCP：devhub_lock 對應 CLI；覆寫解鎖不需要 confirm；lock 要 reason', () => {
  assert.deepEqual(buildCall('devhub_lock', { action: 'lock', here: true, reason: 'r' }).argv, ['lock', '--json', '--here', '--reason=r']);
  assert.deepEqual(buildCall('devhub_lock', { action: 'unlock', path: '/w', override: true }).argv, ['unlock', '--json', '--override', '--', '/w']);
  assert.deepEqual(buildCall('devhub_lock', { action: 'list' }).argv, ['locks', '--json']);
  assert.throws(() => buildCall('devhub_lock', { action: 'lock', path: '/w' }), /reason/);
});
