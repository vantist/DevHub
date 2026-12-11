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

const MANIFESTS = ['.claude-plugin/plugin.json', '.codex-plugin/plugin.json', '.antigravity-plugin/plugin.json', 'plugin.json'];

test('四份 plugin manifest（含 Codex 新格式的根 plugin.json）的 name、version 與 package.json 一致', () => {
  assert.match(pkg.version, /^\d+\.\d+\.\d+/);
  for (const f of MANIFESTS) {
    const m = json(f);
    assert.equal(m.name, 'devhub', f);
    assert.equal(m.version, pkg.version, `${f} version 需與 package.json 同步`);
    assert.ok(m.description, f);
  }
});

test('orca-plugin.json：版本、說明與其他 manifest 一致，引用的檔案存在', () => {
  const m = json('orca-plugin.json'), claude = json('.claude-plugin/plugin.json');
  assert.equal(m.id, 'devhub');
  for (const k of ['version', 'description', 'author', 'homepage', 'repository', 'license']) assert.deepEqual(m[k], k === 'version' ? pkg.version : claude[k], k);
  for (const f of [m.main, m.icon]) assert.ok(fs.existsSync(path.join(ROOT, f)), f);
});

test('根 plugin.json（Agent Plugins）與 .codex-plugin 同步：舊版 Codex 讀後者、新版讀前者，內容不可分歧', () => {
  const root = json('plugin.json'), legacy = json('.codex-plugin/plugin.json');
  assert.equal(root.$schema, 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
  for (const k of ['name', 'version', 'description', 'homepage', 'license', 'keywords']) assert.deepEqual(root[k], legacy[k], k);
  assert.deepEqual(root.extensions['com.openai'].interface, legacy.interface, 'Codex 專屬設定放 extensions.com.openai');
  // 規格的頂層欄位是封閉的，未知欄位會被 client 回報並忽略
  const allowed = ['$schema', 'name', 'version', 'description', 'author', 'homepage', 'repository', 'license', 'keywords', 'extensions'];
  assert.deepEqual(Object.keys(root).filter((k) => !allowed.includes(k)), []);
});

test('四份 manifest 的作者、官網、repository、license、keywords 一致，Codex 的網站與開發者放在 interface', () => {
  const lic = read('LICENSE').match(/^(\w+) License/)?.[1];
  assert.equal(lic, 'MIT');
  const author = { name: 'vantist', url: 'https://github.com/vantist' };
  for (const f of MANIFESTS) {
    const m = json(f);
    assert.deepEqual(m.author, author, f);
    assert.equal(m.homepage, 'https://devhub.vantist.dev', f);
    assert.equal(m.repository, 'https://github.com/vantist/DevHub', f);
    assert.equal(m.license, lic, f);
    assert.ok(m.keywords.includes('devhub'), f);
    assert.ok(!JSON.stringify(m).includes('@') || !/author[^}]*email/.test(JSON.stringify(m)), `${f} 不放 email`);
  }
  // Codex 外掛頁的「網站」讀 interface.websiteURL，不讀頂層 homepage
  for (const i of [json('.codex-plugin/plugin.json').interface, json('plugin.json').extensions['com.openai'].interface]) {
    assert.equal(i.websiteURL, 'https://devhub.vantist.dev');
    assert.equal(i.developerName, 'vantist');
  }
  const mp = json('.claude-plugin/marketplace.json');
  assert.deepEqual(mp.owner, author);
  assert.deepEqual(mp.plugins[0].author, author);
});

test('三個 MCP 宣告檔指向同一個 server，且各自使用該 client 展開的變數', () => {
  const tail = ['bin/devhub.mjs', 'mcp'];
  const claude = json('.mcp.json').mcpServers.devhub;
  const codex = json('mcp.json');
  const agy = json('mcp_config.json').mcpServers.devhub;
  assert.equal(codex.$schema, 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json');
  const variants = [[claude, 'CLAUDE_PLUGIN_ROOT'], [codex.mcpServers.devhub, 'PLUGIN_ROOT'], [agy, 'PLUGIN_ROOT']];
  for (const [srv, v] of variants) {
    assert.equal(srv.command, 'node');
    assert.deepEqual([srv.args[0].replace('${' + v + '}/', ''), srv.args[1]], tail, v);
    assert.ok(srv.args[0].startsWith('${' + v + '}/'), `${v} 需出現在 args[0]`);
  }
  assert.equal(codex.mcpServers.devhub.type, 'stdio', 'Agent Plugins 規格要求每個 stdio server 帶 type');
  assert.ok(fs.existsSync(path.join(ROOT, tail[0])));
});

test('Antigravity 的 hooks.json：SessionStart 是平的 handler 陣列、指令用相對路徑並帶 --agy', () => {
  const group = Object.values(json('hooks.json'));
  assert.equal(group.length, 1);
  const [h] = group[0].SessionStart;
  assert.equal(h.type, 'command');
  assert.match(h.command, /^node \.\/scripts\/session-hint\.mjs --agy$/);
  assert.ok(fs.existsSync(path.join(ROOT, 'scripts/session-hint.mjs')));
  assert.ok(h.timeout >= 12, 'autoStart 最多等 8 秒，timeout 不可低於 12');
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
  for (const k of ['--here', 'claim', 'release', 'Exit codes', 'token', '../../bin/devhub.mjs', 'Ask the user first', 'references/']) assert.ok(s.includes(k), `SKILL.md 缺少「${k}」`);
  assert.match(s, /\| 5 \|[^\n]*claimed by another session[^\n]*do not take it over/);
  assert.ok(s.split('\n').length <= 110, 'SKILL.md 主檔要精簡：細節放 references/');
  const refs = fs.readdirSync(path.join(ROOT, 'skills/devhub/references'));
  for (const f of refs) assert.ok(s.includes(`references/${f}`), `SKILL.md 沒有指到 references/${f}`);
  assert.match(read('skills/devhub/references/services-and-stacks.md'), /Containers/);
  assert.match(read('skills/devhub/references/proxy-and-certs.md'), /TLS|tls/);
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
  assert.match(r.stdout, /not running/);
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
  const i = s.indexOf(cli), j = s.indexOf('3. Neither');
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
