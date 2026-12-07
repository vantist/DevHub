// 未登錄專案的服務推敲（唯讀）：依慣例掃描專案目錄，產生可直接 `service add` 的候選設定、推敲依據與信心。
// 只讀小型設定檔（package.json、launchSettings.json、compose、Procfile、.env 的 PORT…），不寫任何東西、不讀 .env 的其他值。
// 相依性偵測（prestart 安裝指令）重用 worktreeinit 的 detectDep。檔案系統可注入以便測試。
import fs from 'node:fs';
import path from 'node:path';
import { detectDep, HEAVY_DIRS } from './worktreeinit.mjs';

const MAX_READ = 64 * 1024, MAX_DIRS = 40, MAX_CANDIDATES = 12;
const NODE_SCRIPTS = ['dev', 'start', 'serve']; // 依序挑第一個存在的
const ENV_FILES = ['.env.local', '.env.development', '.env'];

/** 前端框架：依 dependencies 判斷，預設 port 與指定 port 的參數寫法（`--port N`／`-p N`／環境變數 PORT）。 */
const FRAMEWORKS = [
  { dep: 'next', name: 'Next.js', port: 3000, flag: '-p' },
  { dep: 'nuxt', name: 'Nuxt', port: 3000, flag: '--port' },
  { dep: 'astro', name: 'Astro', port: 4321, flag: '--port' },
  { dep: '@sveltejs/kit', name: 'SvelteKit', port: 5173, flag: '--port' },
  { dep: 'vite', name: 'Vite', port: 5173, flag: '--port' },
  { dep: '@angular/cli', name: 'Angular', port: 4200, flag: '--port' },
  { dep: '@remix-run/dev', name: 'Remix', port: 3000, flag: '--port' },
  { dep: 'react-scripts', name: 'Create React App', port: 3000, flag: null },
  { dep: 'webpack-dev-server', name: 'webpack-dev-server', port: 8080, flag: '--port' },
  { dep: 'express', name: 'Express', port: 3000, flag: null },
  { dep: 'fastify', name: 'Fastify', port: 3000, flag: null },
  { dep: '@nestjs/core', name: 'NestJS', port: 3000, flag: null },
  { dep: 'koa', name: 'Koa', port: 3000, flag: null },
  { dep: 'hono', name: 'Hono', port: 3000, flag: null },
];

const read = (fsx, p) => { try { const fd = fsx.openSync(p, 'r'); try { const b = Buffer.alloc(MAX_READ); return b.subarray(0, fsx.readSync(fd, b, 0, MAX_READ, 0)).toString('utf8'); } finally { fsx.closeSync(fd); } } catch { return null; } };
const json = (text) => { try { return JSON.parse(text.replace(/^﻿/, '').replace(/^\s*\/\/.*$/gm, '')); } catch { return null; } }; // launchSettings.json 允許 // 註解
const exists = (fsx, p) => { try { return fsx.statSync(p).isFile(); } catch { return false; } };
const posix = (p) => p.split(path.sep).join('/');
const join = (rel, name) => (rel ? `${rel}/${name}` : name);
const validPort = (n) => Number.isInteger(n) && n >= 1 && n <= 65535;

/** 要掃描的目錄（相對根目錄）：根、第一層子目錄，以及 src／apps／packages／services／backend／frontend 底下的子目錄。 */
function scanDirs(root, fsx) {
  const sub = (rel) => { try { return fsx.readdirSync(path.join(root, rel), { withFileTypes: true }).filter((d) => d.isDirectory() && !HEAVY_DIRS.has(d.name) && !d.name.startsWith('.')).map((d) => join(rel, d.name)).sort(); } catch { return []; } };
  const first = sub('');
  const nested = ['src', 'apps', 'packages', 'services', 'backend', 'frontend', 'server', 'client'].flatMap(sub); // packages 在 HEAVY_DIRS（NuGet 目錄）裡，所以不從 first 過濾
  return ['', ...first, ...nested].slice(0, MAX_DIRS);
}

/** .env 系列檔案中 PORT 的值（只取 PORT 這一行）；回傳 {port, file} 或 null。 */
function envPort(root, rel, fsx) {
  for (const f of ENV_FILES) {
    const text = read(fsx, path.join(root, rel, f));
    const m = text && /^\s*(?:export\s+)?PORT\s*=\s*["']?(\d{2,5})["']?\s*(?:#.*)?$/m.exec(text);
    if (m && validPort(Number(m[1]))) return { port: Number(m[1]), file: join(rel, f) };
  }
  return null;
}

const existingEnvFiles = (root, rel, fsx) => ENV_FILES.filter((f) => exists(fsx, path.join(root, rel, f))).slice(0, 1).map((f) => join(rel, f));

/** 腳本文字內明寫的 port：`--port 3001`、`--port=3001`、`-p 3001`、`PORT=3001`。 */
const scriptPort = (s) => { const m = /(?:--port[ =]|(?:^|\s)-p\s*|\bPORT=)(\d{2,5})\b/.exec(s); return m && validPort(Number(m[1])) ? Number(m[1]) : null; };

const slug = (s) => s.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
/** 由目錄與專案名稱產生 key（英文字母開頭、英數底線連字號）。 */
const keyOf = (base, rel, suffix) => {
  const raw = [slug(rel.split('/').pop() || base), suffix].filter(Boolean).join('-');
  const k = /^[A-Za-z]/.test(raw) ? raw : `svc-${raw}`;
  return k.slice(0, 40) || 'web';
};
const routeOf = (key) => `/${key.toLowerCase()}`;

function detectNode(root, rel, fsx, ctx) {
  const pkg = json(read(fsx, path.join(root, rel, 'package.json')) ?? '');
  if (!pkg || typeof pkg !== 'object') return [];
  const scripts = pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
  const script = NODE_SCRIPTS.find((s) => typeof scripts[s] === 'string' && scripts[s].trim());
  if (!script) return [];
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const fw = FRAMEWORKS.find((f) => deps[f.dep] !== undefined);
  const dep = detectDep(root, rel, fsx);
  const pm = dep?.manager === 'pnpm' || dep?.manager === 'yarn' ? dep.manager : 'npm';
  const run = pm === 'yarn' ? `yarn ${script}` : `${pm} run ${script}`;
  const evidence = [`${join(rel, 'package.json')} scripts.${script} = ${JSON.stringify(scripts[script]).slice(0, 120)}`];
  const notes = [];
  // 沒有框架線索時，只有 dev/start 腳本不足以判定是 Web：start 常是 CLI 或建置腳本
  if (!fw && !(script === 'dev' && /\b(serve|server|listen|watch|nodemon|ts-node|tsx)\b/.test(scripts[script])) && !/\b(node|nodemon|ts-node|tsx|serve|http-server)\b/.test(scripts[script])) return [];
  const explicit = scriptPort(scripts[script]);
  const fromEnv = envPort(root, rel, fsx);
  let port, cmd = run, env, source;
  if (explicit) { port = explicit; source = 'script'; evidence.push(`腳本明寫 port ${explicit}`); }
  else if (fromEnv) { port = fromEnv.port; source = 'env'; evidence.push(`${fromEnv.file} 的 PORT=${port}`); }
  else { port = fw?.port ?? 3000; source = 'default'; evidence.push(fw ? `${fw.name} 預設 port ${port}` : '沒有明確 port，採 Node 慣例 3000'); }
  if (fw) evidence.push(`dependencies 含 ${fw.dep}（${fw.name}）`);
  // 非腳本明寫的 port：把 port 固定下來，devhub 的 port 才會與實際監聽一致
  if (source !== 'script') {
    if (fw?.flag) cmd = `${run} -- ${fw.flag} ${port}`;
    else { env = { PORT: String(port) }; notes.push('此框架以環境變數 PORT 決定 port，已預填 env.PORT'); }
  }
  const prestart = dep?.node ? [{ cmd: dep.install, ...(rel ? { cwd: rel } : {}), when: 'changed', watch: [join(rel, dep.lock)] }] : [];
  if (dep?.node) evidence.push(`${join(rel, dep.lock)}（${dep.manager}）→ prestart 安裝相依性`);
  const role = fw && ['Express', 'Fastify', 'NestJS', 'Koa', 'Hono'].includes(fw.name) ? '後端' : '前端';
  const key = keyOf(ctx.base, rel, rel ? '' : 'web');
  return [{ key, role, rel, cmd, port, env, prestart, evidence, notes, confidence: fw && source !== 'default' ? 'high' : fw ? 'medium' : 'low', kind: 'node', envFile: existingEnvFiles(root, rel, fsx) }];
}

function detectDotnet(root, rel, fsx, ctx) {
  const settings = json(read(fsx, path.join(root, rel, 'Properties', 'launchSettings.json')) ?? '');
  const profiles = settings?.profiles && typeof settings.profiles === 'object' ? Object.entries(settings.profiles).filter(([, p]) => p?.commandName === 'Project' && typeof p.applicationUrl === 'string') : [];
  if (!profiles.length) return [];
  const urlsOf = ([, p]) => p.applicationUrl.split(';').map((u) => u.trim()).filter(Boolean);
  const portOf = (u) => { const m = /^https?:\/\/(?:\[[^\]]*\]|[^/:]+):(\d+)/i.exec(u); return m ? Number(m[1]) : null; };
  const [name, prof] = profiles.find((p) => urlsOf(p).some((u) => /^http:/i.test(u))) ?? profiles[0];
  const urls = urlsOf([name, prof]), url = urls.find((u) => /^http:/i.test(u)) ?? urls[0], port = portOf(url);
  if (!validPort(port)) return [];
  const csproj = (() => { try { return fsx.readdirSync(path.join(root, rel)).find((n) => /\.csproj$/i.test(n)); } catch { return null; } })();
  const dep = detectDep(root, rel, fsx);
  const evidence = [`${join(rel, 'Properties/launchSettings.json')} 的 profile ${name}：applicationUrl ${prof.applicationUrl}`];
  if (csproj) evidence.push(`${join(rel, csproj)}`);
  const notes = [];
  if (profiles.length > 1) notes.push(`另有 profile：${profiles.map(([n]) => n).filter((n) => n !== name).join('、')}（改 --launch-profile 即可）`);
  if (/^https:/i.test(url)) notes.push('只有 https 的 applicationUrl：devhub 以 TCP 探測 port，應用程式若重新導向 http 需另行確認');
  const env = prof.environmentVariables?.ASPNETCORE_ENVIRONMENT ? { ASPNETCORE_ENVIRONMENT: String(prof.environmentVariables.ASPNETCORE_ENVIRONMENT) } : undefined;
  const base = csproj ? csproj.replace(/\.csproj$/i, '') : rel.split('/').pop() || ctx.base;
  // 只綁 [::1] 的後端，代理預設的 127.0.0.1 連不到
  const upstreamHost = /^https?:\/\/\[::1\]:/i.test(url) ? '::1' : undefined;
  return [{ key: keyOf(base, '', ''), role: '後端', rel, cmd: `dotnet run --launch-profile ${/\s/.test(name) ? JSON.stringify(name) : name}`, port, env, upstreamHost, prestart: [], evidence, notes, confidence: 'high', kind: 'dotnet', envFile: [] }];
}

function detectPython(root, rel, fsx, ctx) {
  const at = (f) => path.join(root, rel, f);
  const reqText = ['requirements.txt', 'pyproject.toml', 'Pipfile'].map((f) => read(fsx, at(f)) ?? '').join('\n').toLowerCase();
  const hasPy = (n) => new RegExp(`(^|[\\s"'=<>~!\\[,])${n}([\\s"'=<>~!\\[,;]|$)`, 'm').test(reqText);
  const out = [];
  const base = rel.split('/').pop() || ctx.base;
  if (exists(fsx, at('manage.py'))) {
    const port = envPort(root, rel, fsx)?.port ?? 8000;
    out.push({ key: keyOf(base, rel, 'django'), role: '後端', rel, cmd: `python manage.py runserver ${port}`, port, prestart: [], evidence: [`${join(rel, 'manage.py')}（Django）`, `Django runserver 預設 port 8000${port !== 8000 ? `；PORT=${port} 來自 .env` : ''}`], notes: ['python／虛擬環境依專案而定，必要時把 cmd 改成 `.venv/bin/python …` 或 `uv run …`'], confidence: 'high', kind: 'python', envFile: existingEnvFiles(root, rel, fsx) });
  }
  const entry = ['main.py', 'app.py', 'asgi.py', 'wsgi.py', 'app/main.py'].find((f) => exists(fsx, at(f)));
  const src = entry ? read(fsx, at(entry)) ?? '' : '';
  if (entry && (hasPy('fastapi') || hasPy('uvicorn') || /FastAPI\(/.test(src))) {
    const mod = entry.replace(/\.py$/, '').replace(/\//g, '.'), port = envPort(root, rel, fsx)?.port ?? 8000;
    out.push({ key: keyOf(base, rel, 'api'), role: '後端', rel, cmd: `uvicorn ${mod}:app --reload --port ${port}`, port, prestart: [], evidence: [`${join(rel, entry)}${/FastAPI\(/.test(src) ? ' 含 FastAPI()' : ''}`, hasPy('uvicorn') || hasPy('fastapi') ? `${hasPy('fastapi') ? 'fastapi' : 'uvicorn'} 在相依性清單` : 'uvicorn 預設 port 8000'], notes: ['應用物件名稱預設 app；不同請改 cmd'], confidence: /FastAPI\(/.test(src) ? 'high' : 'medium', kind: 'python', envFile: existingEnvFiles(root, rel, fsx) });
  } else if (entry && (hasPy('flask') || /Flask\(/.test(src))) {
    const port = envPort(root, rel, fsx)?.port ?? 5000;
    out.push({ key: keyOf(base, rel, 'flask'), role: '後端', rel, cmd: `flask --app ${entry.replace(/\.py$/, '')} run --port ${port}`, port, prestart: [], evidence: [`${join(rel, entry)}${/Flask\(/.test(src) ? ' 含 Flask()' : ''}`, 'Flask 預設 port 5000'], notes: [], confidence: /Flask\(/.test(src) ? 'medium' : 'low', kind: 'python', envFile: existingEnvFiles(root, rel, fsx) });
  }
  return out;
}

function detectProcfile(root, rel, fsx, ctx) {
  const text = read(fsx, path.join(root, rel, 'Procfile'));
  const m = text && /^web:\s*(.+)$/m.exec(text);
  if (!m) return [];
  const raw = m[1].trim(), fromEnv = envPort(root, rel, fsx), port = fromEnv?.port ?? 5000;
  const usesPort = /\$\{?PORT\}?/.test(raw);
  return [{ key: keyOf(ctx.base, rel, 'web'), role: '', rel, cmd: usesPort ? raw.replace(/\$\{?PORT\}?/g, String(port)) : raw, port, prestart: [], evidence: [`${join(rel, 'Procfile')} 的 web 程序：${raw.slice(0, 100)}`, fromEnv ? `${fromEnv.file} 的 PORT=${port}` : '沒有明確 port，採 Procfile 慣例 5000'], notes: usesPort ? ['cmd 的 $PORT 已替換成實際 port'] : ['cmd 沒用 $PORT，確認應用程式實際監聽的 port 與此一致'], confidence: usesPort && fromEnv ? 'medium' : 'low', kind: 'procfile', envFile: existingEnvFiles(root, rel, fsx) }];
}

/** compose 檔：不引入 YAML 相依，只取 services 區塊每個服務的 image 與 ports；多服務各一個候選（只列有發布 port 的）。 */
function detectCompose(root, rel, fsx, ctx) {
  const file = ['compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml'].find((f) => exists(fsx, path.join(root, rel, f)));
  if (!file) return [];
  const lines = (read(fsx, path.join(root, rel, file)) ?? '').split(/\r?\n/);
  const start = lines.findIndex((l) => /^services:\s*(#.*)?$/.test(l));
  if (start < 0) return [];
  const names = [];
  let cur = null, inPorts = false;
  for (const l of lines.slice(start + 1)) {
    if (/^\S/.test(l) && !/^\s*#/.test(l)) break; // 離開 services 區塊
    const svc = /^ {2}([A-Za-z0-9][\w.-]*):\s*(#.*)?$/.exec(l);
    if (svc) { cur = { name: svc[1], ports: [], image: '' }; names.push(cur); inPorts = false; continue; }
    if (!cur) continue;
    const img = /^ {4}image:\s*["']?([^\s"'#]+)/.exec(l); if (img) cur.image = img[1];
    if (/^ {4}ports:\s*(#.*)?$/.test(l)) { inPorts = true; continue; }
    if (/^ {4}\S/.test(l)) inPorts = false;
    const p = inPorts && /^\s*-\s*["']?(?:[\d.]+:)?(\d{2,5}):\d{2,5}(?:\/\w+)?["']?\s*(?:#.*)?$/.exec(l);
    if (p && validPort(Number(p[1]))) cur.ports.push(Number(p[1]));
  }
  const withPorts = names.filter((s) => s.ports.length);
  if (!withPorts.length) return [];
  const web = (s) => /(web|app|api|frontend|backend|server|nginx|site)/i.test(s.name);
  return [{ key: keyOf(ctx.base, rel, 'compose'), role: '', rel, kind: 'compose-file', composeFile: join(rel, file), port: (withPorts.find(web) ?? withPorts[0]).ports[0], prestart: [], evidence: [`${join(rel, file)} 的 services：${names.map((s) => `${s.name}${s.ports.length ? `（${s.ports.join(',')}）` : ''}`).join('、')}`], notes: ['整份 compose 當成一個服務（devhub 以 compose up -d 啟動）；只需要其中某個容器時改用 `service import-container`'], confidence: 'medium', envFile: [] }];
}

const DETECTORS = [detectNode, detectDotnet, detectPython, detectProcfile, detectCompose];

/** 候選 → `service add` 可直接使用的設定（key、path、port 衝突時由呼叫端處理）。 */
function toConfig(c, repo, root) {
  // 未選專案時 validateContainerFields 要求 composeFile 為絕對路徑
  if (c.kind === 'compose-file') return { key: c.key, kind: 'compose', project: c.key.toLowerCase(), composeFile: repo ? c.composeFile : posix(path.resolve(root, c.composeFile)), ...(c.port ? { port: c.port } : {}), ...(repo ? { repo } : {}), label: c.key };
  return {
    key: c.key, label: c.key, path: routeOf(c.key), port: c.port, ...(c.upstreamHost ? { upstreamHost: c.upstreamHost } : {}), stripPrefix: false, ...(c.role ? { role: c.role } : {}), ...(repo ? { repo } : {}),
    cwd: c.rel, cmd: c.cmd, ...(c.env ? { env: c.env } : {}), ...(c.envFile?.length ? { envFile: c.envFile } : {}), healthcheck: { tcp: true }, ...(c.prestart.length ? { prestart: c.prestart } : {}),
  };
}

/**
 * 掃描專案目錄推敲候選服務；不寫入任何設定。
 * @param {string} root 專案（worktree）根目錄
 * @param {{repo?:string, existing?:Record<string,{port?:number,path?:string}>, fsx?:typeof fs}} [o] existing＝已登錄的服務（用來避開 key／port／path 衝突並標示）
 * @returns {{root:string, repo:string, candidates:{key:string, confidence:'high'|'medium'|'low', evidence:string[], notes:string[], config:object}[]}}
 */
export function suggestServices(root, { repo = '', existing = {}, fsx = fs } = {}) {
  const base = path.basename(path.resolve(root)), ctx = { base };
  const raw = [];
  for (const rel of scanDirs(root, fsx)) for (const d of DETECTORS) { try { raw.push(...d(root, rel, fsx, ctx)); } catch { /* 單一偵測器失敗不影響其他 */ } }
  const used = { keys: new Set(Object.keys(existing)), ports: new Set(Object.values(existing).map((s) => s.port).filter(Boolean)), paths: new Set(Object.values(existing).map((s) => (s.path || '').toLowerCase()).filter(Boolean)) };
  const order = { high: 0, medium: 1, low: 2 };
  const candidates = [];
  for (const c of raw.sort((a, b) => order[a.confidence] - order[b.confidence]).slice(0, MAX_CANDIDATES)) {
    const notes = [...c.notes];
    let { key, port } = c;
    const k0 = key;
    for (let i = 2; used.keys.has(key) || candidates.some((x) => x.config.key === key); i++) key = `${k0.slice(0, 36)}-${i}`;
    if (key !== k0) notes.push(`key ${k0} 已被使用，改為 ${key}`);
    if (port && (used.ports.has(port) || candidates.some((x) => x.config.port === port))) notes.push(`port ${port} 已被其他服務使用：確認後改 port（並同步 cmd 裡的 port 參數）`);
    const cfg = toConfig({ ...c, key, port }, repo, root);
    if (cfg.path) {
      const p0 = cfg.path, taken = (p) => used.paths.has(p.toLowerCase()) || candidates.some((x) => x.config.path?.toLowerCase() === p.toLowerCase());
      for (let i = 2; taken(cfg.path); i++) cfg.path = `${p0}-${i}`;
      if (cfg.path !== p0) notes.push(`代理路徑 ${p0} 已被使用，改為 ${cfg.path}`);
    }
    candidates.push({ key, confidence: c.confidence, evidence: c.evidence, notes, config: cfg });
  }
  return { root: posix(root), repo, candidates };
}
