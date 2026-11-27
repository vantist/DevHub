// 服務設定驗證與 prestart 判斷／執行（純邏輯，檔案系統與外部指令皆可注入以便測試）。
import { KINDS, validateContainerFields } from './container.mjs';
import { parseDependsOn, dependsOnForStore, normalizeHealthcheck, orderByDeps } from './health.mjs';

const KEY_RE = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const WHEN = ['always', 'changed'];

/** 相對路徑必須留在 worktree 內：不可為絕對路徑、不可含 `..` 區段。 */
export const isSafeRelPath = (p) => typeof p === 'string' && !p.startsWith('/') && !p.split(/[\\/]/).includes('..');

/** 標準化 prestart 步驟並驗證；回傳乾淨的步驟陣列，錯誤丟 Error（訊息可直接顯示在編輯器）。 */
export function normalizePrestart(steps) {
  if (steps === undefined || steps === null) return [];
  if (!Array.isArray(steps)) throw new Error('prestart 必須是步驟清單');
  return steps.map((s, i) => {
    const n = `prestart 第 ${i + 1} 步`;
    const cmd = typeof s?.cmd === 'string' ? s.cmd.trim() : '';
    if (!cmd) throw new Error(`${n}：cmd 不可空白`);
    const cwd = (s.cwd ?? '').trim();
    if (cwd && !isSafeRelPath(cwd)) throw new Error(`${n}：cwd 必須是 worktree 內的相對路徑`);
    if (!WHEN.includes(s.when)) throw new Error(`${n}：when 必須是 always 或 changed`);
    const out = { cmd, when: s.when };
    if (cwd) out.cwd = cwd;
    if (s.when === 'changed') {
      const watch = (Array.isArray(s.watch) ? s.watch : []).map((w) => String(w).trim()).filter(Boolean);
      if (!watch.length) throw new Error(`${n}：when=changed 需要至少一個 watch 路徑`);
      if (!watch.every(isSafeRelPath)) throw new Error(`${n}：watch 必須是 worktree 內的相對路徑`);
      out.watch = watch;
    }
    return out;
  });
}

/**
 * 驗證並標準化一個服務設定。
 * @param {Record<string,object>} services 目前全部服務
 * @param {{key:string, [k:string]:any}} input 編輯器送來的內容
 * @param {{isNew:boolean, orcaRepos?:string[]}} opt
 * @returns {object} 可直接寫入 services.json 的服務物件（不含 key）
 */
export function validateService(services, input, { isNew, orcaRepos = null }) {
  const key = typeof input.key === 'string' ? input.key.trim() : '';
  if (!KEY_RE.test(key)) throw new Error('key 只能用英數、底線、連字號，且以英文字母開頭（最長 40 字）');
  if (isNew && key in services) throw new Error(`key 重複：${key}`);
  if (!isNew && !(key in services)) throw new Error(`找不到服務：${key}`);

  const kind = input.kind ?? 'process';
  if (!KINDS.includes(kind)) throw new Error(`kind 只能是 ${KINDS.join('、')}`);
  const isProc = kind === 'process';
  // 容器／compose 的代理路由是選填的（例如 postgres 這類 TCP 服務只顯示 port）；程序服務必填
  const path = typeof input.path === 'string' ? input.path.trim() : '';
  const hasRoute = isProc || path !== '';
  if (hasRoute && (!path.startsWith('/') || path.length < 2 || /[\s?#]/.test(path) || path.endsWith('/'))) throw new Error('path 必須以 / 開頭、不可含空白或 ?#、不可以 / 結尾');
  if (/^\/devhub(\/|$)/i.test(path)) throw new Error('/devhub 保留給 devhub 管理介面，不能當作服務路徑');
  const hasPort = isProc || (input.port !== undefined && input.port !== null && input.port !== '');
  const port = hasPort ? Number(input.port) : undefined;
  if (hasPort && (!Number.isInteger(port) || port < 1 || port > 65535)) throw new Error('port 必須是 1 到 65535 的整數');
  if (path && !hasPort) throw new Error('設了 path 就必須有 port（代理要轉送到哪個 port）');
  for (const [k, s] of Object.entries(services)) {
    if (k === key) continue;
    if (path && s.path && s.path.toLowerCase() === path.toLowerCase()) throw new Error(`path 與服務 ${k} 衝突：${s.path}`);
    if (hasPort && s.port === port) throw new Error(`port 與服務 ${k} 衝突：${port}`);
  }

  const cmd = typeof input.cmd === 'string' ? input.cmd.trim() : '';
  if (isProc && !cmd) throw new Error('cmd 不可空白');
  const repo = (input.repo ?? '').trim();
  if (repo && orcaRepos && !orcaRepos.includes(repo)) throw new Error(`找不到這個專案（Orca 沒有，設定的 repos 也沒有）：${repo}`);
  const cwd = (input.cwd ?? '').trim();
  if (isProc && !isSafeRelPath(cwd)) throw new Error('cwd 必須是 worktree 內的相對路徑（不可含 ..）');

  const env = {};
  for (const [k, v] of Object.entries(input.env || {})) {
    if (!ENV_KEY_RE.test(k)) throw new Error(`環境變數名稱無效：${k}`);
    if (typeof v !== 'string') throw new Error(`環境變數 ${k} 的值必須是文字`);
    env[k] = v;
  }

  let rewriteHeaders = input.rewriteHeaders;
  if (rewriteHeaders !== undefined && rewriteHeaders !== null && Object.keys(rewriteHeaders).length) {
    for (const [h, subs] of Object.entries(rewriteHeaders)) {
      if (!Array.isArray(subs) || !subs.every((x) => x && typeof x.from === 'string' && x.from && typeof x.to === 'string')) throw new Error(`rewriteHeaders.${h} 必須是 [{from,to}] 清單（from 不可空白）`);
    }
  } else rewriteHeaders = undefined;

  const out = isProc ? { path, port, stripPrefix: !!input.stripPrefix } : { ...validateContainerFields(input, kind, services, key), ...(hasRoute ? { path, stripPrefix: !!input.stripPrefix } : {}), ...(hasPort ? { port } : {}) };
  for (const f of ['label', 'role']) { const v = (input[f] ?? '').trim(); if (v.length > 60) throw new Error(`${f} 過長（上限 60 字）`); if (v) out[f] = v; }
  if (repo) out.repo = repo;
  if (input.stopTimeoutSec !== undefined && input.stopTimeoutSec !== null && input.stopTimeoutSec !== '') {
    const t = Number(input.stopTimeoutSec);
    if (!Number.isInteger(t) || t < 1 || t > 300) throw new Error('stopTimeoutSec 必須是 1 到 300 的整數（秒）');
    out.stopTimeoutSec = t;
  }
  if (input.remote && String(input.remote).trim()) out.remote = String(input.remote).trim();
  const deps = dependsOnForStore(parseDependsOn(input.dependsOn, key));
  if (deps) {
    out.dependsOn = deps;
    orderByDeps([key], { ...services, [key]: out }); // 依賴必須存在且不可循環（錯誤訊息含路徑）
  }
  if (!isProc) {
    if (normalizeHealthcheck(input.healthcheck)) throw new Error('容器／compose 服務的健康檢查請寫在映像或 compose 檔（devhub 讀取其結果），不能在這裡設 healthcheck');
    if (rewriteHeaders && hasRoute) out.rewriteHeaders = rewriteHeaders;
    return out;
  }
  const healthcheck = normalizeHealthcheck(input.healthcheck);
  if (healthcheck) out.healthcheck = healthcheck;
  out.cwd = cwd;
  out.cmd = cmd;
  if (Object.keys(env).length) out.env = env;
  if (rewriteHeaders) out.rewriteHeaders = rewriteHeaders;
  const prestart = normalizePrestart(input.prestart);
  if (prestart.length) out.prestart = prestart;
  return out;
}

/** 哪些組合以服務 key 為成員。 */
export function serviceReferrers(stacks, key) {
  return Object.keys(stacks).filter((n) => stacks[n].includes(key));
}

/**
 * 該步驟這次要不要跑。
 * always：一律跑；changed：沒有上次成功紀錄（含換了 worktree）、git HEAD 不同、
 * 或 watch 路徑下有檔案比上次成功時間新就跑。
 * @param {{when:string}} step
 * @param {{at:number, head:string|null}|undefined} last 上次成功紀錄
 * @param {{head:string|null, newest:number}} now 目前 HEAD 與 watch 範圍內最新的 mtime（毫秒）
 */
export function shouldRunPrestart(step, last, now, force = false) {
  if (force || step.when === 'always') return true;
  if (!last) return true;
  if (last.head !== now.head) return true;
  return now.newest > last.at;
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'bin', 'obj']);
const globToRe = (g) => new RegExp('^' + g.split('**').map((p) => p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')).join('.*') + '$');

/**
 * 掃描 watch 路徑（資料夾遞迴、檔案或含 * 的 glob），回傳最新的 mtime（毫秒）；沒有檔案回傳 0。
 * @param {string} root worktree 路徑
 * @param {string[]} patterns 相對 root 的路徑
 * @param {{list:(dir:string)=>{name:string,isDir:boolean}[], mtime:(p:string)=>number}} fsx 檔案系統（可注入）
 */
export function newestMtime(root, patterns, fsx) {
  let newest = 0;
  const walk = (rel, onFile) => {
    let entries;
    try { entries = fsx.list(rel ? `${root}/${rel}` : root); } catch { return; }
    for (const e of entries) {
      if (e.isDir) { if (!SKIP_DIRS.has(e.name)) walk(rel ? `${rel}/${e.name}` : e.name, onFile); }
      else onFile(rel ? `${rel}/${e.name}` : e.name);
    }
  };
  const take = (rel) => { try { newest = Math.max(newest, fsx.mtime(`${root}/${rel}`)); } catch { /* 檔案剛被刪掉就略過 */ } };
  for (const p of patterns) {
    if (/[*?]/.test(p)) { const re = globToRe(p); walk('', (f) => re.test(f) && take(f)); continue; }
    const clean = p.replace(/\/+$/, '');
    try { newest = Math.max(newest, fsx.mtime(`${root}/${clean}`)); } catch { continue; } // 不存在
    walk(clean, take); // 若 p 是檔案，list 會失敗而直接略過（上面已取過 mtime）
  }
  return newest;
}

/**
 * 依序執行 prestart；任一步失敗即中止並丟出帶步驟資訊的錯誤。成功才寫入紀錄。
 * @param {object} o
 * @param {object[]} o.steps 已標準化的步驟
 * @param {string} o.keyPrefix 紀錄 key 前綴（worktree + 服務）
 * @param {boolean} [o.force] 強制全部執行
 * @param {()=>Promise<string|null>} o.getHead 取得 git HEAD
 * @param {(patterns:string[])=>number} o.newest watch 範圍最新 mtime
 * @param {Record<string,{at:number,head:string|null}>} o.records 紀錄表（會被更新）
 * @param {(step:object, i:number)=>Promise<number>} o.exec 執行步驟，回傳 exit code
 * @param {()=>number} o.now 目前時間（毫秒）
 * @param {(i:number, n:number, step:object)=>void} [o.onStep]
 * @returns {Promise<{ran:number[], skipped:number[]}>}
 */
export async function runPrestart({ steps, keyPrefix, force = false, getHead, newest, records, exec, now, onStep = () => {} }) {
  const head = steps.some((s) => s.when === 'changed') ? await getHead() : null;
  const ran = [], skipped = [];
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    const rk = `${keyPrefix}#${i}:${s.cmd}`; // 指令改了就視為新步驟
    const run = shouldRunPrestart(s, records[rk], { head, newest: s.when === 'changed' ? newest(s.watch) : 0 }, force);
    if (!run) { skipped.push(i); continue; }
    onStep(i, steps.length, s);
    const startedAt = now(); // 以開始時間記錄：建置期間才改的檔案下次仍會被視為較新
    const code = await exec(s, i);
    if (code !== 0) throw Object.assign(new Error(`prestart 第 ${i + 1}/${steps.length} 步失敗（exit ${code}）：${s.cmd}`), { step: i, code });
    records[rk] = { at: startedAt, head };
    ran.push(i);
  }
  return { ran, skipped };
}
