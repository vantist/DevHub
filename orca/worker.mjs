// Orca plugin 的 worker：狀態列、啟動／停止／重啟 devhub 伺服器、在 Orca 瀏覽器分頁開管理介面、依 server.autoStart 自動啟動、
// 提供側欄 panel 的資料、直接執行白名單內的低風險動作（jobs.mjs）、把其他指令填進 agent 輸入框、寫出 MCP server 的進入點。
// worker 是 Orca 的 Electron 以 Node 模式執行的精簡環境（沒有 shell rc 的變數、execPath 不是 node），
// 所以伺服器一律交給「使用者 login shell 找得到的 node」執行本 plugin 的 CLI；這裡只做探測與轉呼叫。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ROOT, serverPaths, managementPort, readAutoStart, readVersion, httpGetJson, probe, updateInfo } from '../src/shared/serverctl.mjs';
import { readRelease, coreHash } from '../src/shared/release.mjs';
import { findCli, runStep, cleanOutput } from '../src/server/plugins.mjs';
import { diffState } from '../src/ui/notify.mjs';
import { setLang } from '../src/ui/i18n.mjs';
import { pickLang } from './i18n.mjs';
import { overview, auditView, systemView } from './model.mjs';
import { createAsker, READY_TIMEOUT_MS } from './agent.mjs';
import { createJobs, ACTOR } from './jobs.mjs';

export { pickLang };

/** 狀態列多久探測一次伺服器。 */
export const POLL_MS = 10_000;
/** 通知時間軸保留的筆數（只在記憶體，Orca 重開就清空）。 */
const NOTICE_MAX = 30;
/** Orca 的指令 30 秒逾時；超過這個時間先回應，結果改用通知送出。 */
export const REPLY_MS = 20_000;
/** CLI 指令上限：首次啟動要建立執行期複本並 npm ci。 */
const CLI_TIMEOUT_MS = 11 * 60_000;

const TEXT = {
  'zh-TW': { running: 'devhub 執行中（{v}）', stopped: 'devhub 未執行，按一下啟動並開啟', starting: 'devhub 處理中…', restart: 'devhub 有新版，執行「devhub: 重新啟動」套用', occupied: 'port {port} 被其他程式占用', started: 'devhub 已啟動', already: 'devhub 已在執行', stoppedDone: 'devhub 已停止，它管理的服務維持原狀', restarted: 'devhub 已重新啟動', opened: '已開啟 devhub', openedExternal: '無法開 Orca 分頁，已用外部瀏覽器開啟', openFail: '開不了瀏覽器，請自行開啟 {url}', token: '已啟用管理 token：第一次請在終端機執行 devhub server token url 取得登入網址', busy: '上一個動作還在進行', later: '還在進行中，完成後會通知', noNode: '找不到 node，請安裝 Node.js 20 以上', failed: 'devhub 失敗：{err}' },
  en: { running: 'devhub is running ({v})', stopped: 'devhub is stopped. Click to start and open it', starting: 'devhub is working…', restart: 'A new devhub is ready. Run "devhub: Restart" to apply it', occupied: 'Port {port} is used by another program', started: 'devhub started', already: 'devhub is already running', stoppedDone: 'devhub stopped. The services it manages keep running', restarted: 'devhub restarted', opened: 'Opened devhub', openedExternal: 'Could not open an Orca tab; opened your browser instead', openFail: 'Could not open a browser. Open {url} yourself', token: 'The admin token is on: the first time, run devhub server token url in a terminal to get the sign-in URL', busy: 'The previous action is still running', later: 'Still running. You will be notified when it finishes', noNode: 'node not found. Install Node.js 20 or later', failed: 'devhub failed: {err}' },
  ja: { running: 'devhub 実行中（{v}）', stopped: 'devhub は停止中です。クリックして起動して開きます', starting: 'devhub 処理中…', restart: '新しい devhub があります。「devhub: 再起動」で適用します', occupied: 'ポート {port} は別のプログラムが使用中です', started: 'devhub を起動しました', already: 'devhub はすでに実行中です', stoppedDone: 'devhub を停止しました。管理中のサービスはそのまま動きます', restarted: 'devhub を再起動しました', opened: 'devhub を開きました', openedExternal: 'Orca のタブを開けないため、外部ブラウザーで開きました', openFail: 'ブラウザーを開けません。{url} を開いてください', token: '管理トークンが有効です。初回はターミナルで devhub server token url を実行してログイン URL を取得してください', busy: '前の操作がまだ実行中です', later: 'まだ実行中です。完了したら通知します', noNode: 'node が見つかりません。Node.js 20 以上をインストールしてください', failed: 'devhub が失敗しました：{err}' },
  ko: { running: 'devhub 실행 중({v})', stopped: 'devhub가 꺼져 있습니다. 눌러서 시작하고 엽니다', starting: 'devhub 처리 중…', restart: '새 devhub가 있습니다. "devhub: 다시 시작"으로 적용하세요', occupied: '포트 {port}를 다른 프로그램이 사용 중입니다', started: 'devhub를 시작했습니다', already: 'devhub가 이미 실행 중입니다', stoppedDone: 'devhub를 중지했습니다. 관리하던 서비스는 계속 실행됩니다', restarted: 'devhub를 다시 시작했습니다', opened: 'devhub를 열었습니다', openedExternal: 'Orca 탭을 열 수 없어 외부 브라우저로 열었습니다', openFail: '브라우저를 열 수 없습니다. {url}을 직접 여세요', token: '관리 토큰이 켜져 있습니다. 처음에는 터미널에서 devhub server token url을 실행해 로그인 주소를 받으세요', busy: '이전 작업이 아직 진행 중입니다', later: '아직 진행 중입니다. 끝나면 알려 드립니다', noNode: 'node를 찾을 수 없습니다. Node.js 20 이상을 설치하세요', failed: 'devhub 실패: {err}' },
};

/** `env -0` 的輸出（marker 之後）→ 物件；marker 之前是 shell rc 印的雜訊。 */
export function parseEnv(out, marker) {
  const i = out.indexOf(marker);
  if (i < 0) return null;
  return Object.fromEntries(out.slice(i + marker.length).split('\0').filter((s) => s.indexOf('=') > 0).map((s) => [s.slice(0, s.indexOf('=')), s.slice(s.indexOf('=') + 1)]));
}

/** 使用者的環境變數：worker 拿到的是白名單（沒有 nvm、dotnet 等的 PATH），所以跑一次 login shell 取得；失敗就沿用目前的。 */
export async function userEnv(base = process.env, { platform = process.platform, shell = os.userInfo().shell } = {}) {
  let env = { ...base };
  if (platform !== 'win32' && shell) {
    const marker = '__DEVHUB_ENV__';
    const out = await new Promise((resolve) => {
      const child = execFile(shell, ['-ilc', `printf ${marker}; env -0`], { env: base, timeout: 10_000, maxBuffer: 4 * 1024 * 1024 }, (_e, stdout) => resolve(String(stdout ?? ''))); // rc 結尾失敗也可能已印出環境，所以不看錯誤
      child.stdin?.end(); // 互動式 shell 可能等輸入
    });
    env = { ...env, ...parseEnv(out, marker) };
  }
  delete env.ELECTRON_RUN_AS_NODE; // 傳下去會讓服務裡的 Electron app 以 Node 模式啟動
  return env;
}

/** 跟這個 Orca 一起安裝的 CLI；找不到才找 PATH。Linux 的 `orca` 是 GNOME 螢幕閱讀器，所以找 orca-ide。 */
export function orcaCli(env, { platform = process.platform, execPath = process.execPath } = {}) {
  const name = platform === 'linux' ? 'orca-ide' : 'orca';
  const dir = path.dirname(execPath);
  const res = platform === 'darwin' ? path.join(dir, '..', 'Resources') : path.join(dir, 'resources');
  const bundled = path.join(res, 'bin', platform === 'win32' ? `${name}.cmd` : name);
  return fs.existsSync(bundled) ? bundled : findCli(name, { env, platform });
}

/** 用系統瀏覽器開網址的指令。 */
export const externalOpener = (url, platform = process.platform) => (platform === 'darwin' ? { cmd: 'open', args: [url] }
  : platform === 'win32' ? { cmd: 'rundll32', args: ['url.dll,FileProtocolHandler', url] }
    : { cmd: 'xdg-open', args: [url] });

/** CLI 失敗結果裡的原因：一般是 error；服務操作是 results 裡第一個失敗的服務（連同 Log 尾端）。 */
export function failReason(json) {
  if (json?.error) return json.error;
  const r = json?.results?.find((x) => !x.ok);
  return r ? [`${r.service}：${r.error ?? ''}`, ...(r.logTail ?? [])].join('\n') : '';
}

/** 執行本 plugin 的 devhub CLI（--json），回傳解析後的結果；失敗丟出 CLI 給的原因。 */
function runCli(node, env, args) {
  return new Promise((resolve, reject) => {
    execFile(node, [path.join(ROOT, 'bin', 'devhub.mjs'), ...args, '--json'], { env, cwd: ROOT, timeout: CLI_TIMEOUT_MS, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      let json = null;
      try { json = JSON.parse(stdout); } catch { /* 下面用 stderr */ }
      if (!err && json) return resolve(json);
      reject(new Error(failReason(json) || String(stderr).trim() || err?.message || 'unknown error'));
    });
  });
}

/** MCP 進入點的固定位置：manifest 的 mcpServers 沒有 plugin 目錄的佔位符，只能指到寫死的路徑。 */
export const mcpShimPath = ({ env = process.env, home = os.homedir(), platform = process.platform } = {}) =>
  path.join((platform === 'win32' && env.APPDATA) || path.join(home, '.config'), 'devhub', 'orca-mcp.mjs');

/** 寫出進入點，指向目前這一版 plugin 的 CLI；plugin 更新後 worker 重新啟動時覆寫。 */
export function writeMcpShim(file = mcpShimPath()) {
  const cli = pathToFileURL(path.join(ROOT, 'src', 'cli', 'cli.mjs')).href;
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, `// 由 devhub 的 Orca plugin 產生，請勿修改。\nimport { main } from ${JSON.stringify(cli)};\nprocess.exitCode = await main(['mcp']);\n`);
}

/**
 * plugin 的行為本體；外部相依可注入給測試用。
 * @param {object} orca Orca 給 worker 的 API
 */
export function createPlugin(orca, deps = {}) {
  const {
    getEnv = userEnv, find = findCli, cli = runCli, run = runStep, probeFn = probe, orcaBin = orcaCli, get = httpGetJson,
    locale = Intl.DateTimeFormat().resolvedOptions().locale, replyMs = REPLY_MS, platform = process.platform,
  } = deps;
  const text = TEXT[pickLang(locale)];
  const t = (key, p = {}) => text[key].replace(/\{(\w+)\}/g, (_, k) => p[k] ?? '');
  const log = (m) => orca.log?.(m);
  const host = (method, params) => orca.host.call(method, params).catch((e) => log(`${method}: ${e.message}`));
  const notify = (body) => host('notifications.show', { title: 'devhub', body });

  let envPromise = null, source = null, busy = false, shown = '', timer = null, seen = null, lang = pickLang(locale);
  const notices = [];
  const env = () => (envPromise ??= getEnv());
  /** 這份 plugin 的版本資訊，拿來判斷執行中的伺服器要不要重啟；檔案在 worker 存活期間不變。 */
  const self = () => (source ??= { root: ROOT, version: readVersion(ROOT), ...readRelease(ROOT), coreHash: coreHash(ROOT) });

  async function server() {
    const e = await env(), port = managementPort(e);
    return { e, port, ...(await probeFn(port, (p, url, ms) => httpGetJson(p, url, ms, e))) };
  }

  async function setStatus(tone, tooltip) {
    const key = `${tone}|${tooltip}`;
    if (key === shown) return;
    shown = key;
    await host('statusBar.update', { id: 'devhub', text: 'devhub', tone, tooltip });
  }

  async function refresh() {
    if (busy) return;
    const s = await server();
    if (busy || s.kind === 'unknown') return; // 暫時沒回應：維持上一個狀態
    if (s.kind === 'none') return setStatus('neutral', t('stopped'));
    if (s.kind === 'other') return setStatus('danger', t('occupied', { port: s.port }));
    const info = s.info && updateInfo({ running: true, managed: true, ...s.info }, self());
    return info?.restart ? setStatus('warning', t('restart')) : setStatus('success', t('running', { v: s.info?.version ?? '?' }));
  }
  const poll = () => refresh().then(collect).catch((e) => log(e.message));

  /** 比對前後兩次狀態，把值得注意的變化記進時間軸；判斷規則與網頁通知相同。 */
  async function collect() {
    const state = await api('/api/state');
    if (!state) { seen = null; return; }
    const next = { ...state, update: await api('/api/update').catch((e) => { log(e.message); return null; }) };
    setLang(lang);
    for (const e of diffState(seen, next)) notices.unshift({ at: Date.now(), key: e.key, title: e.title, body: e.body });
    notices.splice(NOTICE_MAX);
    seen = next;
  }

  /** 執行一個 `devhub server <sub>`。 */
  async function serverCommand(...args) {
    const e = await env(), node = find('node', { env: e });
    if (!node) throw new Error(t('noNode'));
    return cli(node, e, ['server', ...args]);
  }

  async function start() {
    const r = await serverCommand('start');
    return t(r.already ? 'already' : 'started');
  }

  /** 帶上使用者資料目錄：Orca CLI 才會找到啟動這個 worker 的那個 Orca。 */
  const orcaEnv = (e) => ({ ...e, ...(process.env.ORCA_USER_DATA_PATH ? { ORCA_USER_DATA_PATH: process.env.ORCA_USER_DATA_PATH } : {}) });

  async function open() {
    let s = await server();
    if (s.kind !== 'devhub') { await serverCommand('start'); s = await server(); }
    const url = `http://127.0.0.1:${s.port}/`;
    // token 網址不放進指令參數（同機其他使用者看得到）：開一般網址，登入一次後 cookie 就留在瀏覽器
    const token = (await serverCommand('token')).requireToken ? `\n${t('token')}` : '';
    const bin = orcaBin(s.e);
    // 不帶 --worktree：worker 不在任何 workspace 裡，Orca 會開在使用者目前看的那個
    if (bin && (await run({ cmd: bin, args: ['tab', 'create', '--url', url, '--focus', '--json'], env: orcaEnv(s.e), timeoutMs: 15_000 })).ok) return t('opened') + token;
    const ext = await run({ ...externalOpener(url, platform), env: s.e, timeoutMs: 15_000 });
    return t(ext.ok ? 'openedExternal' : 'openFail', { url }) + token;
  }

  /** 一次只做一件事；太久先回應，完成後用通知回報；任何錯誤都變成文字（worker 有未接住的 rejection 會整個掛掉）。 */
  async function act(fn) {
    if (busy) return t('busy');
    busy = true;
    await setStatus('accent', t('starting'));
    const done = fn().catch((e) => t('failed', { err: e.message })).finally(() => { busy = false; return poll(); });
    let late = false, clock;
    const wait = new Promise((resolve) => { clock = setTimeout(() => { late = true; resolve(t('later')); }, replyMs); });
    done.then((msg) => { if (late) return notify(msg); });
    return Promise.race([done, wait]).finally(() => clearTimeout(clock));
  }

  const commands = {
    'devhub.open': () => act(open),
    'devhub.start': () => act(start),
    'devhub.stop': () => act(async () => { await serverCommand('stop'); return t('stoppedDone'); }),
    'devhub.restart': () => act(async () => { await serverCommand('restart'); return t('restarted'); }),
  };

  /** 側欄按鈕直接執行的動作：背景跑 devhub CLI，panel 輪詢 jobs 看進度與結果。 */
  const jobs = createJobs({
    run: async (argv) => {
      const e = await env(), node = find('node', { env: e });
      if (!node) throw new Error(t('noNode'));
      return cli(node, e, [...argv, '--actor', ACTOR]);
    },
    services: async () => ((await api('/api/state'))?.services ?? []).map((s) => ({ key: s.key, port: s.port })),
  }); // 結果由 panel 依語系顯示；這裡只有動作代碼、目標與 CLI 的原始輸出

  /** 讀管理 API；devhub 沒在執行回傳 null。 */
  async function api(url) {
    const s = await server();
    if (s.kind !== 'devhub') return null;
    const r = await get(s.port, url, 10_000, s.e);
    if (r.status !== 200) throw new Error(r.json?.error || `HTTP ${r.status}`);
    return r.json;
  }

  const ask = createAsker({
    // 失敗要讓 panel 知道原因，所以不用吞錯誤的 host()
    call: (method, params) => orca.host.call(method, params),
    waitReady: async (terminalId) => {
      const e = await env(), bin = orcaBin(e);
      if (!bin) return false;
      return (await run({ cmd: bin, args: ['terminal', 'wait', '--terminal', terminalId, '--for', 'tui-idle', '--timeout-ms', String(READY_TIMEOUT_MS), '--json'], env: orcaEnv(e), timeoutMs: READY_TIMEOUT_MS + 5000 })).ok;
    },
  });

  /** panel 的請求。 */
  const requests = {
    overview: async () => {
      const state = await api('/api/state');
      if (!state) return { running: false };
      return { running: true, ...overview(state, await api('/api/update').catch((e) => { log(e.message); return null; })) };
    },
    logs: async ({ key }) => {
      const r = await api(`/api/logs/${encodeURIComponent(String(key))}/text?tail=30`);
      return { text: cleanOutput((r?.lines ?? []).join('\n')).slice(-8000) };
    },
    activity: async ({ locale: l } = {}) => {
      if (l) lang = pickLang(l);
      return { notices, audit: auditView((await api('/api/audit?limit=30'))?.entries) };
    },
    system: async () => {
      const server = await api('/api/server');
      if (!server) return null;
      // 一項讀不到不影響其他項
      const part = (url) => api(url).catch((e) => { log(`${url}: ${e.message}`); return null; });
      const [update, state, repos, worktreeInit, ai] = await Promise.all(['/api/update', '/api/state', '/api/repos', '/api/worktree-init', '/api/ai'].map(part));
      return systemView({ server, update, machine: state?.machine, repos, worktreeInit, ai });
    },
    ask: (input) => ask(input),
    exec: async (input) => {
      const r = await jobs.start(input ?? {});
      return r.ok ? { ok: true, id: r.job.id } : { ok: false, reason: r.reason };
    },
    jobs: async () => ({ jobs: jobs.list() }),
    dismiss: async ({ id } = {}) => ({ ok: jobs.dismiss(id) }),
    open: async () => ({ ok: true, message: await commands['devhub.open']() }),
  };

  /** 啟用時：依設定自動啟動，並開始更新狀態列。 */
  async function boot() {
    timer = setInterval(poll, POLL_MS);
    const s = await server();
    if (s.kind === 'none' && readAutoStart(serverPaths(s.e).config)) {
      const msg = await act(start);
      log(msg);
    } else await poll();
  }

  return { commands, requests, boot: () => boot().catch((e) => { log(e.message); return notify(t('failed', { err: e.message })); }), refresh, poll, dispose: () => clearInterval(timer) };
}

let plugin = null;

/** Orca 的進入點；不等 boot 完成（worker 啟動有 10 秒期限）。 */
export default function activate(orca) {
  plugin = createPlugin(orca);
  for (const [id, fn] of Object.entries(plugin.commands)) orca.commands.register(id, fn);
  for (const [name, fn] of Object.entries(plugin.requests)) orca.panels.handle(name, fn);
  try { writeMcpShim(); } catch (e) { orca.log?.(`MCP: ${e.message}`); }
  plugin.boot();
}

export function deactivate() {
  plugin?.dispose();
}
