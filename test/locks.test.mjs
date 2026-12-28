import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { formatLockReason, parseLockReason, repoLocks, worktreeAt, lockAt, rewriteLockReason } from '../src/server/locks.mjs';
import { extractPaths, scanPathRefs } from '../src/server/pathrefs.mjs';

const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'pipe' });
function repo() {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-locks-'))), main = path.join(root, 'main'), wt = path.join(root, 'wt');
  fs.mkdirSync(main);
  git(main, 'init', '-q');
  git(main, 'commit', '-q', '--allow-empty', '-m', 'i');
  git(main, 'worktree', 'add', '-q', wt, '-b', 'w');
  return { root, main, wt };
}

test('鎖定原因：devhub 的鎖帶建立者與時間；其他工具的鎖原樣保留', () => {
  const raw = formatLockReason('不能刪 [測試]', { actor: 'agent:claude-code', session: 's-1', at: '2026-01-02T03:04:05.000Z' });
  assert.deepEqual(parseLockReason(raw), { source: 'devhub', reason: '不能刪 [測試]', by: 'agent:claude-code', session: 's-1', at: '2026-01-02T03:04:05.000Z' });
  assert.equal(parseLockReason(formatLockReason('r', { actor: 'ui', session: null, at: 't' })).session, null);
  assert.deepEqual(parseLockReason('claude agent 123'), { source: 'external', reason: 'claude agent 123', by: null, session: null, at: null });
});

test('讀 git 的鎖：子目錄認得工作區、主 checkout 標記出來、目錄刪掉仍列得出、解鎖立刻消失', (t) => {
  const { root, main, wt } = repo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(wt, 'sub'));
  const w = worktreeAt(path.join(wt, 'sub'));
  assert.equal(w.root, wt);
  assert.equal(w.main, false);
  assert.equal(worktreeAt(main).main, true);
  assert.equal(worktreeAt(root), null);
  assert.equal(lockAt(w.adminDir), null);
  git(main, 'worktree', 'lock', '--reason', '中文原因', wt);
  assert.equal(lockAt(w.adminDir).reason, '中文原因');
  fs.rmSync(wt, { recursive: true });
  const [l] = repoLocks(main);
  assert.equal(l.path, wt);
  assert.equal(l.missing, true);
  git(main, 'worktree', 'unlock', wt);
  assert.deepEqual(repoLocks(main), []);
});

test('extractPaths：認得引號、~、$HOME；含變數與網址略過', () => {
  const home = path.resolve('/home/u');
  const got = extractPaths('KIT=/opt/kit/x\nsh "$HOME/a b/run.sh" ~/c/d.sh --url=http://localhost/api $X/y /tmp/$N /tmp/*.log', home);
  assert.deepEqual(got.sort(), ['/opt/kit/x', path.join(home, 'a b/run.sh'), path.join(home, 'c/d.sh')].map((p) => path.normalize(p)).sort());
});

test('scanPathRefs：腳本寫死的工作區未鎖定要提醒、鎖定後消失、不存在要報錯；網址路徑不算', (t) => {
  const { root, main, wt } = repo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const script = path.join(root, 'link.sh'), gone = path.join(root, 'gone');
  fs.writeFileSync(script, `# /nope/in/comment\nKIT=${wt}\nGONE=${gone}\nHIDDEN=${root}/.cache/out\nMAIN=${main}\n`);
  const services = { api: { cmd: `sh ${script}`, env: { PUBLIC_URL: '/botBuilder/api' } } };
  const scan = () => scanPathRefs(services, { home: root });
  assert.deepEqual(scan(), [{ service: 'api', path: wt, status: 'unlocked', worktree: wt, via: script }, { service: 'api', path: gone, status: 'missing', via: script }]);
  git(main, 'worktree', 'lock', wt);
  assert.deepEqual(scan().map((r) => r.status), ['missing']);
});

test('改寫鎖定原因：全程保持鎖定；寫入失敗時原鎖仍有效', (t) => {
  const { root, main, wt } = repo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(main, 'worktree', 'lock', '--reason', '原本的原因', wt);
  const { adminDir } = worktreeAt(wt);
  const rename = t.mock.method(fs, 'renameSync', () => { throw new Error('disk full'); });
  assert.throws(() => rewriteLockReason(adminDir, '新原因'), /disk full/);
  rename.mock.restore();
  assert.equal(lockAt(adminDir).reason, '原本的原因');
  assert.throws(() => git(main, 'worktree', 'remove', wt), /locked/);
  assert.deepEqual(fs.readdirSync(adminDir).filter((n) => n.startsWith('locked')), ['locked']);
  rewriteLockReason(adminDir, '新原因');
  assert.match(git(main, 'worktree', 'list', '--porcelain', '-z').toString(), /locked /);
  assert.equal(lockAt(adminDir).reason, '新原因');
});

test('scanPathRefs：依實際 cwd 解析直接呼叫的相對腳本（cmd、cd、prestart）', (t) => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-rel-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const app = path.join(root, 'app'), gone = (n) => path.join(root, n);
  for (const [file, n] of [['svc/scripts/start.sh', 'a'], ['svc/sub/next.sh', 'b'], ['tools/pre.sh', 'c']]) {
    fs.mkdirSync(path.dirname(path.join(app, file)), { recursive: true });
    fs.writeFileSync(path.join(app, file), `X=${gone(n)}\n`);
  }
  const services = { api: { repo: 'x', cwd: 'svc', cmd: 'bash ./scripts/start.sh && cd sub && sh "next.sh"', prestart: [{ cmd: 'bash pre.sh', cwd: 'tools', when: 'always' }] } };
  const got = scanPathRefs(services, { home: root, worktreeOf: () => app });
  assert.deepEqual(got.map((r) => [r.path, path.relative(app, r.via)]), [['a', 'svc/scripts/start.sh'], ['b', 'svc/sub/next.sh'], ['c', 'tools/pre.sh']].map(([n, f]) => [gone(n), path.normalize(f)]));
  assert.deepEqual(scanPathRefs(services, { home: root }), []);
});

test('scanPathRefs：只有命令位置的 cd 才切換掃描目錄', (t) => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-cd-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const app = path.join(root, 'app');
  fs.mkdirSync(path.join(app, 'tools'), { recursive: true });
  fs.writeFileSync(path.join(app, 'start.sh'), `X=${path.join(root, 'here')}\n`);
  fs.writeFileSync(path.join(app, 'tools/start.sh'), `X=${path.join(root, 'there')}\n`);
  const scan = (cmd) => scanPathRefs({ api: { repo: 'x', cwd: '', cmd } }, { home: root, worktreeOf: () => app }).map((r) => path.basename(r.path));
  assert.deepEqual(scan('echo cd tools && bash ./start.sh'), ['here']);
  assert.deepEqual(scan('echo ok; cd tools && bash ./start.sh'), ['there']);
  assert.deepEqual(scan('if true; then cd tools; bash ./start.sh; fi'), ['there']);
});
