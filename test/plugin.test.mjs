// agent plugin 打包：manifest 格式、版本同步、skill 單一來源、CLI 可單獨執行。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const pkg = json('package.json');

const MANIFESTS = ['.claude-plugin/plugin.json', '.codex-plugin/plugin.json', '.antigravity-plugin/plugin.json'];

test('三家 plugin manifest 的 name、version 與 package.json 一致', () => {
  assert.match(pkg.version, /^\d+\.\d+\.\d+/);
  for (const f of MANIFESTS) {
    const m = json(f);
    assert.equal(m.name, 'devhub', f);
    assert.equal(m.version, pkg.version, `${f} version 需與 package.json 同步`);
    assert.ok(m.description, f);
  }
});

test('marketplace 指向 repo 根目錄的 devhub plugin', () => {
  const claude = json('.claude-plugin/marketplace.json');
  assert.equal(claude.name, 'devhub');
  assert.ok(claude.owner?.name);
  assert.deepEqual(claude.plugins.map((p) => [p.name, p.source]), [['devhub', './']]);
  const codex = json('.agents/plugins/marketplace.json');
  assert.equal(codex.name, 'devhub');
  const [p] = codex.plugins;
  assert.equal(p.name, 'devhub');
  assert.deepEqual(p.source, { source: 'local', path: '.' });
  assert.ok(p.policy?.installation && p.policy?.authentication && p.category);
});

test('Codex manifest 的 skills 路徑存在，且 skill 只有一份（無 symlink、無複本）', () => {
  assert.equal(json('.codex-plugin/plugin.json').skills, './skills/');
  const skill = read('skills/devhub/SKILL.md');
  assert.match(skill, /^---\nname: devhub\ndescription: .+\n---/);
  const found = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (['node_modules', '.git', '.devhub'].includes(e.name)) continue;
    const p = path.join(d, e.name);
    assert.ok(!e.isSymbolicLink(), `${p} 不可是 symlink（Windows 的 git symlink 不可靠）`);
    if (e.isDirectory()) walk(p); else if (e.name === 'SKILL.md') found.push(path.relative(ROOT, p));
  } };
  for (const d of ['skills', 'commands', 'hooks', 'bin', 'scripts']) walk(path.join(ROOT, d));
  assert.deepEqual(found, [path.join('skills', 'devhub', 'SKILL.md')]);
});

test('skill 涵蓋必要規則', () => {
  const s = read('skills/devhub/SKILL.md');
  for (const k of ['--here', 'claim', 'release', 'exit code', '容器', 'TLS', 'token', '../../bin/devhub.mjs']) assert.ok(s.includes(k), `SKILL.md 缺少「${k}」`);
  assert.match(s, /5[^\n]*被其他 session 保留[^\n]*停下/);
});

test('Claude 指令與 SessionStart hook 的檔案存在且格式正確', () => {
  for (const c of ['restart', 'status', 'logs', 'start', 'stop', 'update']) assert.match(read(`commands/${c}.md`), /^---\ndescription: .+\n/, c);
  const h = json('hooks/hooks.json').hooks.SessionStart[0].hooks[0];
  assert.equal(h.type, 'command');
  const rel = h.command.match(/\$\{CLAUDE_PLUGIN_ROOT\}\/(\S+?)"/)[1];
  assert.ok(fs.existsSync(path.join(ROOT, rel)), rel);
});

/** 追蹤 CLI 進入點的靜態 import（只收相對路徑），回傳需要複製的檔案。 */
function importClosure(entry) {
  const seen = new Set(); const stack = [entry];
  while (stack.length) {
    const f = stack.pop(); if (seen.has(f)) continue; seen.add(f);
    for (const m of fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(/^\s*(?:import|export)\s[^'"]*?from\s+'([^']+)'|^\s*import\s+'([^']+)'/gm)) {
      const spec = m[1] || m[2];
      if (spec.startsWith('node:')) continue;
      assert.ok(spec.startsWith('.'), `CLI 不可依賴第三方套件：${f} → ${spec}`);
      stack.push(path.posix.normalize(path.posix.join(path.posix.dirname(f), spec)));
    }
  }
  return [...seen];
}

test('CLI 單獨可執行：只複製它 import 到的檔案，仍能跑 --help', () => {
  const files = importClosure('bin/devhub.mjs');
  assert.ok(!files.includes('devhub.mjs'), `CLI 不應拉進 server 進入點：${files}`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-client-'));
  try {
    for (const f of [...files, 'package.json']) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.copyFileSync(path.join(ROOT, f), path.join(dir, f)); }
    const r = spawnSync(process.execPath, [path.join(dir, 'bin/devhub.mjs'), '--help'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /devhub/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('session-hint：devhub 未執行時提示並正常結束（autoStart 預設關閉，不會啟動）', () => {
  const cfg = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-hint-')), 'services.json');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/session-hint.mjs')], { encoding: 'utf8', env: { ...process.env, DEVHUB_URL: 'http://127.0.0.1:1', DEVHUB_CONFIG: cfg } });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /未執行/);
  assert.ok(!fs.existsSync(cfg), 'hook 不可建立或修改設定檔');
});

test('版本升到 0.2.0 以上（server 指令從這版開始），hook timeout 足夠 autoStart 等待', () => {
  const [maj, min] = pkg.version.split('.').map(Number);
  assert.ok(maj > 0 || min >= 2, pkg.version);
  assert.ok(json('hooks/hooks.json').hooks.SessionStart[0].hooks[0].timeout >= 12);
});

test('Claude 指令與 skill 優先用 plugin 自己的 CLI（CLAUDE_PLUGIN_ROOT，加引號），全域 devhub 只是最後退路', () => {
  const cli = 'node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs"';
  for (const c of ['restart', 'status', 'logs', 'start', 'stop', 'update']) {
    const t = read(`commands/${c}.md`);
    assert.ok(t.includes(cli), `commands/${c}.md 需執行 ${cli}`);
    assert.doesNotMatch(t, /執行 `devhub /, `commands/${c}.md 不可直接執行全域 devhub`);
  }
  const s = read('skills/devhub/SKILL.md');
  const i = s.indexOf(cli), j = s.indexOf('3. 都沒有');
  assert.ok(i >= 0 && j > i, 'SKILL.md 需先列 CLAUDE_PLUGIN_ROOT，再列全域 devhub');
  assert.ok(s.indexOf('../../bin/devhub.mjs') < j, 'Codex／agy 的 plugin 相對路徑需排在全域 devhub 之前');
});

test('docs/agents.md 說明 plugin 與 npm link 並存時以哪一份為準', () => {
  const d = read('docs/agents.md');
  assert.match(d, /plugin 與 npm link 並存/);
  assert.match(d, /--force-older/);
});

test('Claude Code plugin 的 .mcp.json 以 plugin 自己的 CLI 註冊 devhub mcp（不依賴全域 devhub）', () => {
  const s = json('.mcp.json').mcpServers.devhub;
  assert.equal(s.command, 'node');
  assert.deepEqual(s.args, ['${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs', 'mcp']);
  assert.ok(fs.existsSync(path.join(ROOT, 'bin/devhub.mjs')));
});
