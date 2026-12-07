// 服務推敲（唯讀）：各類專案的 fixture、既有服務衝突、CLI 輸出，以及 SessionStart 的專案提示。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { suggestServices } from '../src/server/suggest.mjs';
import { projectHint, sessionHint } from '../scripts/session-hint.mjs';
import { findWorktree } from '../src/cli/cli.mjs';
import { normalizeHealthcheck } from '../src/shared/health.mjs';
import { validateService } from '../src/server/svc.mjs';

/** 以 {相對路徑: 內容} 建出暫存專案目錄。 */
function project(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dh-suggest-'));
  for (const [rel, body] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), typeof body === 'string' ? body : JSON.stringify(body)); }
  return root;
}
const pkg = (scripts, deps = {}) => ({ name: 'x', scripts, devDependencies: deps });
const first = (root, o) => suggestServices(root, o).candidates[0];

test('Vite：dev 腳本、預設 5173，port 以 -- --port 固定；lockfile 產生 prestart；信心 medium', () => {
  const c = first(project({ 'package.json': pkg({ dev: 'vite' }, { vite: '^5' }), 'package-lock.json': '{}' }), { repo: 'demo' });
  assert.equal(c.config.port, 5173); assert.equal(c.config.cmd, 'npm run dev -- --port 5173'); assert.equal(c.config.repo, 'demo');
  assert.deepEqual(c.config.prestart, [{ cmd: 'npm ci --prefer-offline', when: 'changed', watch: ['package-lock.json'] }]);
  assert.equal(c.confidence, 'medium'); assert.ok(c.evidence.some((e) => /Vite 預設 port 5173/.test(e)));
});

test('Next：腳本明寫 -p 3100 → 採用該 port、信心 high、不改 cmd；pnpm 用 pnpm run', () => {
  const c = first(project({ 'package.json': pkg({ dev: 'next dev -p 3100' }, { next: '14' }), 'pnpm-lock.yaml': '' }));
  assert.equal(c.config.port, 3100); assert.equal(c.config.cmd, 'pnpm run dev'); assert.equal(c.confidence, 'high');
  assert.equal(c.config.prestart[0].cmd, 'pnpm install --frozen-lockfile');
});

test('Nuxt／Astro／Angular／SvelteKit 的預設 port 與參數', () => {
  for (const [dep, port, flag] of [['nuxt', 3000, '--port'], ['astro', 4321, '--port'], ['@angular/cli', 4200, '--port'], ['@sveltejs/kit', 5173, '--port']]) {
    const c = first(project({ 'package.json': pkg({ start: 'x' }, { [dep]: '1' }) }));
    assert.equal(c.config.port, port, dep); assert.match(c.config.cmd, new RegExp(`npm run start -- ${flag} ${port}$`), dep);
  }
});

test('.env 的 PORT 優先於框架預設；只取 PORT，envFile 預填存在的檔案；CRA 以 env.PORT 指定', () => {
  const c = first(project({ 'package.json': pkg({ start: 'react-scripts start' }, { 'react-scripts': '5' }), '.env': 'SECRET=abc\nPORT=3456\n' }));
  assert.equal(c.config.port, 3456); assert.deepEqual(c.config.env, { PORT: '3456' }); assert.deepEqual(c.config.envFile, ['.env']);
  assert.ok(!JSON.stringify(c).includes('abc'), '不得輸出 .env 的其他值');
});

test('monorepo：子目錄各自成為候選，cwd 與 prestart 的路徑相對根目錄', () => {
  const r = suggestServices(project({ 'web/package.json': pkg({ dev: 'vite' }, { vite: '5' }), 'web/pnpm-lock.yaml': '', 'api/package.json': pkg({ dev: 'nodemon server.js' }, { express: '4' }) }));
  const web = r.candidates.find((c) => c.config.cwd === 'web'), api = r.candidates.find((c) => c.config.cwd === 'api');
  assert.equal(web.config.prestart[0].cwd, 'web'); assert.deepEqual(web.config.prestart[0].watch, ['web/pnpm-lock.yaml']);
  assert.equal(api.config.role, '後端'); assert.equal(api.config.port, 3000);
  assert.notEqual(web.config.port, api.config.port);
});

test('非 Web：沒有 dev／start／serve、或 start 不像伺服器 → 沒有候選', () => {
  assert.deepEqual(suggestServices(project({ 'package.json': pkg({ build: 'tsc', test: 'node --test' }) })).candidates, []);
  assert.deepEqual(suggestServices(project({ 'README.md': 'hi', 'src/lib.rs': '' })).candidates, []);
  assert.deepEqual(suggestServices(project({ 'package.json': pkg({ dev: 'tsc -w' }) })).candidates, []);
});

test('.NET：launchSettings.json（含註解）取 http 的 applicationUrl 與 profile', () => {
  const c = first(project({ 'src/Api/Api.csproj': '<Project/>', 'src/Api/Properties/launchSettings.json': '{\n // 註解\n "profiles": { "https": { "commandName": "Project", "applicationUrl": "https://localhost:7001;http://localhost:5101" }, "IIS": { "commandName": "IISExpress" } } }' }));
  assert.equal(c.config.port, 5101); assert.equal(c.config.cwd, 'src/Api'); assert.equal(c.config.cmd, 'dotnet run --launch-profile https'); assert.equal(c.confidence, 'high'); assert.equal(c.config.key, 'Api');
});

test('ipv6 loopback upstream：applicationUrl 綁 [::1] 時預填 upstreamHost，其他 loopback 不填', () => {
  const dotnet = (url) => first(project({ 'Api/Api.csproj': '', 'Api/Properties/launchSettings.json': JSON.stringify({ profiles: { web: { commandName: 'Project', applicationUrl: url } } }) }));
  const v6 = dotnet('https://[::1]:8444');
  assert.equal(v6.config.port, 8444); assert.equal(v6.config.upstreamHost, '::1');
  assert.doesNotThrow(() => validateService({}, v6.config, { isNew: true }));
  for (const url of ['http://localhost:5000', 'http://127.0.0.1:5000']) {
    const c = dotnet(url);
    assert.equal(c.config.port, 5000, url); assert.ok(!('upstreamHost' in c.config), url);
  }
});

test('Python：Django、FastAPI、Flask', () => {
  const dj = first(project({ 'manage.py': '' }));
  assert.equal(dj.config.cmd, 'python manage.py runserver 8000'); assert.equal(dj.config.port, 8000);
  const fa = first(project({ 'main.py': 'app = FastAPI()', 'requirements.txt': 'fastapi\nuvicorn\n' }));
  assert.equal(fa.config.cmd, 'uvicorn main:app --reload --port 8000'); assert.equal(fa.confidence, 'high');
  const fl = first(project({ 'app.py': 'app = Flask(__name__)', 'requirements.txt': 'flask==3\n' }));
  assert.equal(fl.config.port, 5000); assert.match(fl.config.cmd, /^flask --app app run --port 5000$/);
});

test('Procfile：$PORT 替換成實際 port，低信心', () => {
  const c = first(project({ Procfile: 'web: node server.js --port $PORT\nworker: node w.js\n', '.env': 'PORT=4100' }));
  assert.equal(c.config.cmd, 'node server.js --port 4100'); assert.equal(c.config.port, 4100);
  assert.equal(first(project({ Procfile: 'web: ruby app.rb' })).confidence, 'low');
});

test('compose：整份 compose 當一個服務，列出發布的 port；沒有 port 就不列', () => {
  const yml = 'services:\n  db:\n    image: postgres:16\n    ports:\n      - "5432:5432"\n  web:\n    build: .\n    ports:\n      - "8080:80"\n';
  const c = first(project({ 'docker-compose.yml': yml }));
  assert.equal(c.config.kind, 'compose'); assert.equal(c.config.port, 8080);
  // 未選專案 → 絕對路徑（validateContainerFields 的要求）；有 repo 則維持相對
  const root = project({ 'docker-compose.yml': yml });
  assert.ok(path.isAbsolute(first(root).config.composeFile) && first(root).config.composeFile.endsWith('/docker-compose.yml'));
  assert.equal(first(root, { repo: 'demo' }).config.composeFile, 'docker-compose.yml');
  assert.ok(c.evidence[0].includes('db（5432）') && c.evidence[0].includes('web（8080）'));
  assert.deepEqual(suggestServices(project({ 'compose.yaml': 'services:\n  job:\n    image: x\n' })).candidates, []);
});

test('已登錄的服務：key、port、path 衝突時改名並在備註標示；不寫入任何檔案', () => {
  const root = project({ 'package.json': pkg({ dev: 'vite' }, { vite: '5' }) });
  const before = fs.readdirSync(root).sort();
  const base = path.basename(root);
  const c = first(root, { existing: { [`${base}-web`]: { port: 5173, path: `/${base.toLowerCase()}-web` } } });
  assert.ok(c.notes.some((n) => /port 5173 已被其他服務使用/.test(n)));
  assert.ok(c.notes.some((n) => /已被使用，改為/.test(n)));
  assert.deepEqual(fs.readdirSync(root).sort(), before);
});

test('path 衝突：迴圈遞增避開已登錄服務（key 不同但同 path）', () => {
  const root = project({ 'package.json': pkg({ dev: 'vite' }, { vite: '5' }) });
  const key = first(root).key.toLowerCase();
  const c = first(root, { existing: { a: { path: `/${key}` }, b: { path: `/${key}-2` }, c: { path: `/${key}-3` } } });
  assert.equal(c.config.path, `/${key}-4`);
  assert.ok(c.notes.some((n) => n.includes(`/${key}-4`)));
});

test('path 衝突：同批候選之間也不重複', () => {
  const root = project({ 'a/package.json': pkg({ dev: 'vite' }, { vite: '5' }), 'b/package.json': pkg({ dev: 'vite' }, { vite: '5' }) });
  const ps = suggestServices(root).candidates.map((x) => x.config.path);
  assert.equal(new Set(ps).size, ps.length);
});

test('預填設定可通過 validateService（直接 service add 不會被擋）', () => {
  for (const files of [{ 'package.json': pkg({ dev: 'vite' }, { vite: '5' }), 'package-lock.json': '{}', '.env.local': 'A=1' }, { 'src/Api/Api.csproj': '', 'src/Api/Properties/launchSettings.json': '{"profiles":{"http":{"commandName":"Project","applicationUrl":"http://localhost:5200"}}}' }, { 'manage.py': '' }, { Procfile: 'web: node s.js' }, { 'docker-compose.yml': 'services:\n  web:\n    ports:\n      - "8080:80"\n' }]) {
    const c = first(project(files), { repo: 'demo' }); // compose 必須有 repo 才用相對路徑
    assert.doesNotThrow(() => validateService({}, c.config, { isNew: true }), JSON.stringify(c.config));
    if (c.config.healthcheck) assert.ok(normalizeHealthcheck(c.config.healthcheck));
  }
});

// ---------- SessionStart 專案提示 ----------
const WT = { demo: [{ path: '/w/main', branch: 'main' }, { path: '/w/feat', branch: 'feat-x' }] };
const web = () => ({ candidates: [{ key: 'web' }] }), none = () => ({ candidates: [] });
const deps = (suggest) => ({ findWorktree, suggest });
const state = (services) => ({ worktrees: WT, services });

test('hook：repo 已有服務 → 列 key、port、執行在哪個 worktree，並叫 agent 用 restart --here', () => {
  const t = projectHint(state([{ key: 'api', repo: 'demo', port: 5001, runningWorktree: '/w/main' }, { key: 'web', repo: 'demo', port: 3000, runningWorktree: '/w/feat' }, { key: 'x', repo: 'other', port: 1 }]), '/w/feat/src', deps(web));
  assert.match(t, /managed by devhub/); assert.match(t, /api :5001 running in main;/); assert.match(t, /web :3000 running in feat-x \(this worktree\)/);
  assert.match(t, /devhub restart --here/); assert.match(t, /do not start your own server or pick another port/); assert.doesNotMatch(t, /x :1/);
  assert.match(projectHint(state([{ key: 'api', repo: 'demo', port: 5001 }]), '/w/feat', deps(web)), /api :5001 stopped/);
});

test('hook：repo 沒有服務且像 Web → 建議先 service suggest、確認後才 service add', () => {
  const t = projectHint(state([]), '/w/feat', deps(web));
  assert.match(t, /not in devhub yet/); assert.match(t, /devhub service suggest --here/); assert.match(t, /only after they confirm/);
});

test('hook：非 Web、不在已登錄的 worktree、查不到 state、只有容器服務 → 不輸出', () => {
  assert.equal(projectHint(state([]), '/w/feat', deps(none)), '');
  assert.equal(projectHint(state([]), '/elsewhere', deps(web)), '');
  assert.equal(projectHint(null, '/w/feat', deps(web)), '');
  assert.equal(projectHint(state([{ key: 'pg', repo: 'demo', kind: 'container', port: 5432 }]), '/w/feat', deps(web)), '');
  assert.equal(projectHint(state([]), '/w/feat', deps(() => { throw new Error('boom'); })), '');
});

const running = { managementPort: () => 4999, serverPaths: () => ({}), inspect: async () => ({ running: true, root: '/p' }), updateHint: () => null, readVersion: () => '1' };
test('sessionHint 整合：devhub 執行中時附上專案提示；沒在執行或查不到 state 時維持原提示', async () => {
  const withProj = await sessionHint({ root: '/p', load: async () => running, cwd: '/w/feat', hubState: async () => state([]), projectDeps: async () => deps(web) });
  assert.match(withProj, /devhub is running/); assert.match(withProj, /service suggest --here/);
  const noState = await sessionHint({ root: '/p', load: async () => running, cwd: '/w/feat', hubState: async () => null, projectDeps: async () => deps(web) });
  assert.doesNotMatch(noState, /managed by devhub|not in devhub yet/); assert.match(noState, /devhub is running/);
  const notRunning = await sessionHint({ root: '/p', load: async () => ({ ...running, inspect: async () => ({ running: false }), readAutoStart: () => false }), cwd: '/w/feat', hubState: async () => { throw new Error('不該呼叫'); } });
  assert.match(notRunning, /not running/); assert.doesNotMatch(notRunning, /suggest/);
  const broken = await sessionHint({ root: '/p', load: async () => running, cwd: '/w/feat', hubState: async () => state([]), projectDeps: async () => { throw new Error('載入失敗'); } });
  assert.match(broken, /devhub is running/);
});
