// plugin 自動更新輔助（零依賴，CLI 與 SessionStart hook 共用）：
// 1) 在 Claude Code 使用者 settings.json 啟用 marketplace 的 autoUpdate（第三方 marketplace 預設關閉，無法由 marketplace.json 預設開啟）。
// 2) 比對遠端與本機 plugin 版本，有新版只提示，不自動改動任何東西。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ROOT } from '../shared/paths.mjs';
import { compareSemver, serverPaths } from '../shared/serverctl.mjs';
import { coreDiffers, readRelease, parseRelease, needsMigration } from '../shared/release.mjs';

export const PLUGIN_ROOT = ROOT;
/** marketplace 與 plugin 名稱（見 .claude-plugin/marketplace.json）。 */
export const MARKETPLACE = 'devhub';
/** 正式發佈的 GitHub repo（owner/repo）；Claude Code、Codex 的 marketplace add 都可直接用這個簡寫。 */
export const REPO = 'vantist/DevHub';
/** 遠端檢查的最短間隔：hook 每個 session 都會跑，不能每次都連網。 */
export const CHECK_INTERVAL_MS = 60 * 60 * 1000;
/** git 連網逾時；背景執行，不影響 session 啟動。 */
export const GIT_TIMEOUT_MS = 15_000;
/** fetch 讀 GitHub raw 的逾時；失敗會退回 git，所以比 git 短。 */
export const RAW_TIMEOUT_MS = 8_000;
/** 背景檢查進行中的保護期：避免連續開 session 時重複啟動。 */
const LOCK_MS = 2 * 60 * 1000;
/** 連續失敗幾次才在 hook 提示（單次離線屬正常，不打擾）。 */
export const FAIL_NOTICE_AT = 3;

/** 從原始碼網址（repository，舊版 manifest 沒有時用 homepage）取 GitHub 的 owner/repo；不是 GitHub 網址回傳 null。 */
export const githubRepoOf = (homepage) => homepage.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1] ?? null;

/** 讀 plugin 根目錄的 manifest：版本、git 來源（repository + .git）、GitHub repo（可讀 raw 版本檔時才有）、是否為 git clone（開發者）。 */
export function localInfo(root = PLUGIN_ROOT) {
  const m = JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin', 'plugin.json'), 'utf8'));
  // homepage 是官網（devhub.vantist.dev），git 來源看 repository；舊版 manifest 只有 homepage，退回用它
  const source = m.repository || m.homepage;
  if (!m.version || !source) throw new Error(`${root}/.claude-plugin/plugin.json 缺少 version 或 repository／homepage`);
  return { version: m.version, url: `${source.replace(/\/$/, '')}.git`, repo: githubRepoOf(source), isClone: fs.existsSync(path.join(root, '.git')) };
}

/** Claude Code 使用者設定檔位置（尊重 CLAUDE_CONFIG_DIR）。 */
export const claudeSettingsPath = (env = process.env) => path.join(env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json');

/**
 * 算出開關 autoUpdate 後的設定（純函式，不改傳入物件，其餘鍵逐字保留）。
 * 既有項目保留原 source，只動 autoUpdate（例外：source 是舊來源時換成 GitHub 的 repo，見 legacySourceOf）；關閉必須明寫 false，刪鍵不會還原。
 * @returns {object} 新設定
 */
export function withAutoUpdate(settings, { name, url, repo = null }, on) {
  const data = structuredClone(settings);
  const mk = data.extraKnownMarketplaces;
  if (mk !== undefined && (mk === null || typeof mk !== 'object' || Array.isArray(mk))) throw new Error('settings.json 的 extraKnownMarketplaces 不是物件，已中止且未修改任何檔案');
  const cur = mk?.[name];
  if (cur !== undefined && (cur === null || typeof cur !== 'object' || Array.isArray(cur))) throw new Error(`settings.json 的 extraKnownMarketplaces.${name} 不是物件，已中止且未修改任何檔案`);
  if (cur === undefined && !on) return data;
  data.extraKnownMarketplaces = { ...(mk ?? {}), [name]: cur ? { ...cur, ...(repo && legacySourceOf(cur.source) ? { source: { source: 'github', repo } } : {}), autoUpdate: on } : { source: repo ? { source: 'github', repo } : { source: 'git', url }, autoUpdate: on } };
  return data;
}

/** 目前 autoUpdate 狀態：true／false／null（未設定）。 */
export const autoUpdateOf = (settings, name = MARKETPLACE) => settings?.extraKnownMarketplaces?.[name]?.autoUpdate ?? null;

/**
 * 開關 settings.json 的 autoUpdate；冪等，已是目標值不寫檔。寫入前備份為 `<檔名>.devhub-bak-<時間>`，再以暫存檔換名寫入。
 * 檔案不存在視為空設定；內容不是合法 JSON 就中止，不覆寫。
 * @returns {{file: string, changed: boolean, applied: boolean, backup: string|null, before: boolean|null, after: object}}
 */
export function setAutoUpdate({ file, info = localInfo(), on, apply = true, now = Date.now() }) {
  let text = null;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  let before;
  try { before = text === null || !text.trim() ? {} : JSON.parse(text); } catch (e) { throw new Error(`${file} 不是合法 JSON，已中止且未修改：${e.message}`); }
  if (before === null || typeof before !== 'object' || Array.isArray(before)) throw new Error(`${file} 最外層不是物件，已中止且未修改`);
  const after = withAutoUpdate(before, { name: MARKETPLACE, url: info.url, repo: info.repo }, on);
  const changed = JSON.stringify(after) !== JSON.stringify(before);
  const res = { file, changed, applied: false, backup: null, before: autoUpdateOf(before), after };
  if (!changed || !apply) return res;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (text !== null) { res.backup = `${file}.devhub-bak-${new Date(now).toISOString().replace(/[:.]/g, '-')}`; fs.copyFileSync(file, res.backup); }
  const indent = text?.match(/^\{\n( +)"/)?.[1].length ?? 2;
  const tmp = `${file}.tmp-${process.pid}`;
  try { fs.writeFileSync(tmp, JSON.stringify(after, null, indent) + '\n'); fs.renameSync(tmp, file); }
  catch (e) { try { fs.unlinkSync(tmp); } catch { /* 暫存檔可能不存在 */ } throw e; }
  res.applied = true;
  return res;
}

// ---------- 遠端版本檢查 ----------
const dirOf = (env) => serverPaths(env).dir;
export const cacheFile = (env = process.env) => path.join(dirOf(env), 'update-check.json');

export function readCache(env = process.env) {
  try { return JSON.parse(fs.readFileSync(cacheFile(env), 'utf8')); } catch { return null; }
}
function writeCache(env, data) {
  const f = cacheFile(env);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(data, null, 2) + '\n');
}

/** raw.githubusercontent.com 的版本檔網址（HEAD ＝預設分支，與使用者安裝到的內容一致）。 */
const rawUrl = (repo, file) => `https://raw.githubusercontent.com/${repo}/HEAD/${file}`;

/** 兩語系的更新紀錄檔名（繁體中文為準，英文同步）。 */
export const CHANGELOG_FILES = { zh: 'CHANGELOG.md', en: 'CHANGELOG.en.md' };
/** 快取的遠端更新紀錄每個語系最多保留的字元數（最新版在最前面，截斷只會丟最舊的）。 */
export const CHANGELOG_MAX = 200_000;

/** CHANGELOG 版本標題：`## 0.14.0 — 2026-12-01`（日期可省略，向下相容舊格式），也接受 Keep a Changelog 的 `## [0.14.0] - 2026-12-01`。 */
export const CHANGELOG_HEADING = /^## \[?([^\s\]]+)\]?(?:\s+[—–-]\s+(\d{4}-\d{2}-\d{2}))?\s*$/;

/** 把 CHANGELOG 依 `## <版本> — <日期>` 切成 [{version, date, body}]（date 沒寫為 null；body 是該版 markdown，不含標題）；不是版號的標題（例如 Unreleased）略過。 */
export function changelogSections(md) {
  const out = [];
  let cur = null;
  for (const line of String(md ?? '').split(/\r?\n/)) {
    const h = CHANGELOG_HEADING.exec(line);
    if (h) { cur = compareSemver(h[1], '0.0.0') == null ? null : { version: h[1], date: h[2] ?? null, lines: [] }; if (cur) out.push(cur); continue; }
    if (/^## /.test(line)) { cur = null; continue; }
    cur?.lines.push(line);
  }
  return out.map((s) => ({ version: s.version, date: s.date, body: s.lines.join('\n').trim() }));
}

/** 取版本區間 (from, to] 的更新內容，新到舊排序；to 省略＝不設上限。 */
export const changesBetween = (md, from, to = null) => changelogSections(md).filter((s) => compareSemver(s.version, from) > 0 && (to == null || compareSemver(s.version, to) <= 0)).sort((a, b) => compareSemver(b.version, a.version));

/** 一版更新內容的摘要：每條列點取粗體標題（沒有粗體取前 60 字）；CLI 與 MCP 用。 */
export const changeSummary = (body) => body.split('\n').filter((l) => l.startsWith('- ')).map((l) => (/^- \*\*(.+?)\*\*/.exec(l)?.[1] ?? l.slice(2, 62)).trim());

/** 這一版的「升級須知」是否要求重啟 devhub 伺服器（CHANGELOG 慣例：粗體的「需要重啟」／「requires restarting」，日、韓文為「…再起動が必要」「…재시작해야 합니다」；「不需重啟」不算）。 */
export const changeNeedsRestart = (body) => /\*\*(需要重啟|requires restarting|[^*]*再起動が必要|[^*]*재시작해야 합니다)/.test(body);

/** 一版更新內容的對外形狀：版本、發布日期（沒寫為 null）、完整 markdown、條列標題摘要、是否需重啟。 */
export const describeChange = (c) => ({ version: c.version, date: c.date ?? null, body: c.body, titles: changeSummary(c.body), restart: changeNeedsRestart(c.body) });

/** 以 fetch 讀 GitHub raw 的 plugin.json 與 package.json：不需 git、不寫暫存庫；package.json 讀不到（舊版沒宣告）時核心版本當作未知。 */
export async function fetchRemoteVersionRaw({ repo, fetchFn = fetch }) {
  const get = async (file) => {
    const res = await fetchFn(rawUrl(repo, file), { signal: AbortSignal.timeout(RAW_TIMEOUT_MS), headers: { 'user-agent': 'devhub-update-check' } });
    if (!res.ok) throw new Error(`GitHub raw ${file} 回應 ${res.status}`);
    return res.json();
  };
  const v = (await get('.claude-plugin/plugin.json')).version;
  if (!v) throw new Error('遠端 plugin.json 沒有 version');
  let release = parseRelease(null);
  try { release = parseRelease((await get('package.json')).devhub); } catch { /* 未知 */ }
  // 更新紀錄只是附加資訊：讀不到不讓版本檢查失敗
  const changelog = {};
  for (const [lang, file] of Object.entries(CHANGELOG_FILES)) {
    try {
      const res = await fetchFn(rawUrl(repo, file), { signal: AbortSignal.timeout(RAW_TIMEOUT_MS), headers: { 'user-agent': 'devhub-update-check' } });
      if (res.ok) changelog[lang] = (await res.text()).slice(0, CHANGELOG_MAX);
    } catch { /* 略過 */ }
  }
  return { version: v, release, changelog };
}

/** 以 shallow fetch 取遠端 HEAD 的 plugin.json 版本（不需 tag、不寫入 plugin 目錄；暫存庫放在 devhub 設定目錄）。 */
export function fetchRemoteVersionGit({ url, env = process.env, run = spawnSync }) {
  const repo = path.join(dirOf(env), 'update-check.git');
  const opts = { encoding: 'utf8', timeout: GIT_TIMEOUT_MS, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', GCM_INTERACTIVE: 'never' } };
  const git = (args) => {
    const r = run('git', ['-C', repo, ...args], opts);
    if (r.error) throw new Error(r.error.code === 'ETIMEDOUT' ? `git 逾時（${GIT_TIMEOUT_MS / 1000} 秒）` : r.error.message);
    if (r.status !== 0) {
      const lines = (r.stderr || '').trim().split('\n');
      throw new Error((lines.find((l) => /^(fatal|error):/.test(l)) ?? lines.at(-1) ?? `git ${args[0]} 失敗`).replace(/\/\/[^/@\s]+@/g, '//')); // 不外洩網址內的帳密
    }
    return r.stdout;
  };
  fs.mkdirSync(repo, { recursive: true });
  if (!fs.existsSync(path.join(repo, 'HEAD'))) git(['init', '--bare', '-q']);
  git(['fetch', '-q', '--depth', '1', url, 'HEAD']);
  const v = JSON.parse(git(['show', 'FETCH_HEAD:.claude-plugin/plugin.json'])).version;
  if (!v) throw new Error('遠端 plugin.json 沒有 version');
  // 遠端核心版本：決定更新後要不要重啟；讀不到（舊版沒宣告）當作未知，不讓整個檢查失敗
  let release = parseRelease(null);
  try { release = parseRelease(JSON.parse(git(['show', 'FETCH_HEAD:package.json'])).devhub); } catch { /* 未知 */ }
  const changelog = {};
  for (const [lang, file] of Object.entries(CHANGELOG_FILES)) { try { changelog[lang] = git(['show', `FETCH_HEAD:${file}`]).slice(0, CHANGELOG_MAX); } catch { /* 略過 */ } }
  return { version: v, release, changelog };
}

/**
 * 取遠端版本：有 GitHub repo 先用 fetch 讀 raw 檔；失敗（沒網路、被 proxy 擋、raw 異常）退回 git shallow fetch（git 會吃 HTTPS_PROXY 與憑證設定）。
 * 兩條都失敗時丟出 git 的原因。
 */
export async function fetchRemoteVersion({ url, repo = null, env = process.env, run = spawnSync, fetchFn = fetch }) {
  if (repo) { try { return await fetchRemoteVersionRaw({ repo, fetchFn }); } catch { /* 退回 git */ } }
  return fetchRemoteVersionGit({ url, env, run });
}

/**
 * 執行一次遠端檢查並寫入快取；失敗時記錄原因與連續失敗次數（hook 之外的 `devhub plugin check` 看得到）。
 * @returns {{checkedAt: number, local: string, remote?: string, error?: string, failures: number}}
 */
export async function refreshCheck({ env = process.env, now = Date.now(), info = localInfo(), fetchFn = fetchRemoteVersion } = {}) {
  const prev = readCache(env);
  let rec;
  try {
    const r = await fetchFn({ url: info.url, repo: info.repo, env }), v = typeof r === 'string' ? { version: r, release: parseRelease(null) } : r; // 測試與舊呼叫端回傳字串
    const log = v.changelog && Object.keys(v.changelog).length ? v.changelog : prev?.remoteChangelog ?? null; // 這次沒取到更新紀錄就沿用上次的
    rec = { checkedAt: now, local: info.version, remote: v.version, remoteRelease: v.release ?? parseRelease(null), remoteChangelog: log, failures: 0 };
  } catch (e) { rec = { checkedAt: now, local: info.version, error: e.message, failures: (prev?.failures ?? 0) + 1, remote: prev?.remote, remoteRelease: prev?.remoteRelease ?? null, remoteChangelog: prev?.remoteChangelog ?? null }; }
  writeCache(env, rec);
  return rec;
}

/** 更新指令（Claude Code）；版本以 plugin.json 為準，所以兩步都要。 */
export const UPDATE_CMD = 'claude plugin marketplace update devhub && claude plugin update devhub@devhub';

/** 更新方式說明：PATH 上有 claude 指令就給指令，否則（只裝 Claude 桌面 App）請使用者在 App 內用 /plugin 介面更新。 */
export const updateHow = (hasClaude = claudeOnPath()) => (hasClaude ? `可執行：${UPDATE_CMD}` : '這台沒有 claude 指令（只裝了 Claude 桌面 App？），請在 Claude App 內用 /plugin 介面的 Marketplaces 更新 devhub marketplace，再更新 devhub plugin');

/** PATH 上有沒有 claude 指令（Windows 含 .exe／.cmd）。 */
export function claudeOnPath(env = process.env) {
  const key = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
  const names = process.platform === 'win32' ? ['claude.exe', 'claude.cmd', 'claude.bat', 'claude'] : ['claude'];
  return String(env[key] ?? '').split(path.delimiter).filter(Boolean).some((d) => names.some((n) => { try { return fs.statSync(path.join(d, n)).isFile(); } catch { return false; } }));
}

/** 從舊來源（私有 GitLab）搬到 GitHub 的指令（Claude Code）：移除舊 marketplace、加入 GitHub 的、重新安裝 plugin。 */
export const MIGRATE_CMD = `claude plugin marketplace remove devhub && claude plugin marketplace add ${REPO} && claude plugin install devhub@devhub`;

/** marketplace 來源（settings.json 或 known_marketplaces.json 的 source 物件）是不是舊的：非 GitHub 的 ${REPO}（git／url／github 種類）就回傳描述字串，否則 null；本機目錄（開發者）不算。 */
export function legacySourceOf(s) {
  if (!s || typeof s !== 'object' || !['git', 'url', 'github'].includes(s.source)) return null;
  const where = s.url ?? s.repo;
  if (typeof where !== 'string') return null;
  const repo = githubRepoOf(where.replace(/\.git$/, '')) ?? where;
  if (repo.toLowerCase() === REPO.toLowerCase()) return null;
  return where.replace(/\/\/[^/@\s]+@/g, '//'); // 不外洩網址內的帳密
}

/**
 * 找 Claude Code 裡 devhub marketplace 登記的舊來源（見 legacySourceOf），沒有回傳 null。
 * 看兩個地方：使用者 settings.json 的 extraKnownMarketplaces.devhub.source、plugins/known_marketplaces.json 的 devhub.source；讀不到一律略過。
 */
export function legacyMarketplace(env = process.env) {
  const dir = env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
  const sources = [read(claudeSettingsPath(env))?.extraKnownMarketplaces?.[MARKETPLACE]?.source, read(path.join(dir, 'plugins', 'known_marketplaces.json'))?.[MARKETPLACE]?.source];
  return sources.map(legacySourceOf).find(Boolean) ?? null;
}

/** 更新後要不要重啟 devhub 伺服器的說明（遠端沒宣告核心版本＝舊版，視為要重啟）。 */
export const restartText = (needs, migrates = false) => (needs ? '此更新含核心變更，套用後需執行 devhub server restart（受管服務不受影響）' : '此更新不需重啟 devhub 伺服器，管理頁重新整理即可套用') + (migrates ? '；新版啟動時會自動轉換設定檔與狀態檔格式（先備份為 .bak-<時間>）' : '');

/** 遷移提示：marketplace 還登記著舊來源（legacy）時，告知改用 GitHub 的指令。 */
export const migrateText = (legacy, hasClaude = claudeOnPath()) => `devhub 已改由 GitHub（${REPO}）發佈，這台的 marketplace 還登記著舊來源（${legacy}），之後收不到更新。請告知使用者${hasClaude ? `可執行：${MIGRATE_CMD}` : `在 Claude App 內用 /plugin 介面移除舊的 devhub marketplace，改加入 ${REPO} 並重新安裝 devhub plugin（這台沒有 claude 指令）`}（設定與服務不受影響）。`;

/**
 * 依快取產生提示；沒有要說的回傳 null。localCore：本機核心版本資訊 {coreVersion, coreHash}，用來判斷更新要不要重啟；
 * legacy：legacyMarketplace() 的結果（舊來源），有值時一律附上遷移指令。
 */
export function noticeFrom(cache, localVersion, localCore = {}, legacy = null, hasClaude = claudeOnPath()) {
  const migrate = legacy ? `\n${migrateText(legacy, hasClaude)}` : '';
  if (!cache) return legacy ? migrateText(legacy, hasClaude) : null;
  if (cache.remote && compareSemver(cache.remote, localVersion) > 0) {
    return `devhub plugin 有新版 ${cache.remote}（目前 ${localVersion}）。請告知使用者${updateHow(hasClaude)}（重開 Claude Code 後套用；${restartText(coreDiffers(localCore, cache.remoteRelease), needsMigration(localCore, cache.remoteRelease))}）；不要自行更新。${migrate}`;
  }
  if ((cache.failures ?? 0) >= FAIL_NOTICE_AT) return `devhub 遠端版本檢查已連續失敗 ${cache.failures} 次（${cache.error}）；不影響使用，詳情 devhub plugin check。${migrate}`;
  return legacy ? migrateText(legacy, hasClaude) : null;
}

/**
 * SessionStart hook 用：只讀快取、立即回傳；快取過期（或不存在）時分離出背景行程更新，結果下一個 session 才看得到。
 * git clone（開發者）不檢查。任何失敗回傳 null，不影響 session。
 */
export function updateNotice({ env = process.env, now = Date.now(), root = PLUGIN_ROOT, spawnFn = spawn } = {}) {
  try {
    const info = localInfo(root);
    if (info.isClone || env.DEVHUB_NO_UPDATE_CHECK === '1') return null;
    const cache = readCache(env);
    const age = now - (cache?.checkedAt ?? 0);
    if (!cache || age >= CHECK_INTERVAL_MS) {
      writeCache(env, { ...(cache ?? {}), local: info.version, checkedAt: now - CHECK_INTERVAL_MS + LOCK_MS }); // 保護期：LOCK_MS 內不重複啟動
      const child = spawnFn(process.execPath, [path.join(root, 'src', 'cli', 'pluginupdate.mjs'), '--refresh'], { detached: true, stdio: 'ignore', windowsHide: true, env });
      child.on?.('error', () => {});
      child.unref?.();
    }
    return noticeFrom(cache, info.version, readRelease(root), legacyMarketplace(env));
  } catch { return null; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2] === '--refresh') {
  // 第三個參數：來源根目錄（devhub server 的執行期複本沒有 plugin.json）
  try { await refreshCheck({ info: localInfo(process.argv[3] || PLUGIN_ROOT) }); } catch { /* 背景行程：失敗已由 refreshCheck 記錄，其餘不處理 */ }
}
