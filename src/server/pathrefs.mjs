// 掃描服務設定與它呼叫的腳本裡寫死的路徑：指到不存在就報錯，指到沒上鎖的工作區就提醒鎖定（不自動上鎖）。
// 相對路徑只認指令直接呼叫的腳本。只是文字比對的啟發式：變數組出來的路徑、第二層腳本不會看到。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lockAt, worktreeAt } from './locks.mjs';

const SCRIPT_EXT = new Set(['.sh', '.bash', '.zsh', '.mjs', '.cjs', '.js', '.ts', '.py', '.ps1', '.cmd', '.bat']);
const SCRIPT_MAX = 256 * 1024;
const PREFIX = String.raw`(?:~|\$HOME|\$\{HOME\}|%USERPROFILE%)(?=[\\/])|[A-Za-z]:(?=[\\/])|(?=/)`;
const QUOTED = new RegExp(String.raw`(["'])((?:${PREFIX})[^"'\n]*)\1`, 'g');
const BARE = new RegExp(String.raw`(?<=^|[\s=(;|&<>])((?:${PREFIX})[\\/][^\s"'\`;|&<>()\[\],:=*?{}$]*)([*?{$])?`, 'gm');
const HOME_PREFIX = /^(?:~|\$HOME|\$\{HOME\}|%USERPROFILE%)/;

/** 文字裡看起來是絕對路徑的字串（含 `~`、`$HOME`）；含變數或萬用字元的略過。 */
export function extractPaths(text, home = os.homedir()) {
  const out = new Set();
  const add = (p) => {
    const full = path.normalize(p.replace(HOME_PREFIX, () => home)).replace(/(?<=.)[\\/]+$/, '');
    if (!/[*?{}$]/.test(full)) out.add(full);
  };
  const rest = String(text).replace(QUOTED, (_, q, p) => { add(p); return ' '; });
  for (const m of rest.matchAll(BARE)) if (!m[2]) add(m[1]);
  return [...out];
}

const under = (p, dir) => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);
/** 路徑的第一層存在才算檔案路徑：`/api/v1`、`/botBuilder` 之類的網址路徑不算。 */
function looksLikeFile(p) {
  const { root } = path.parse(p), parts = p.slice(root.length).split(path.sep).filter(Boolean);
  return parts.length >= 2 && fs.existsSync(path.join(root, parts[0]));
}
const TEMP = ['/tmp', '/var', '/dev', '/private', os.tmpdir()];
/** 腳本裡的路徑常是它自己要建立的輸出；只有家目錄下、不在隱藏資料夾的才當成「應該存在」。 */
const expected = (p, home, inScript) => (inScript
  ? under(p, home) && !path.relative(home, p).split(path.sep).some((s) => s.startsWith('.'))
  : under(p, home) || !TEMP.some((d) => under(p, d)));

function check(p, home, inScript) {
  if (!looksLikeFile(p)) return null;
  if (!fs.existsSync(p)) return expected(p, home, inScript) ? { status: 'missing' } : null;
  const w = worktreeAt(p);
  return w && !w.main && !lockAt(w.adminDir) ? { status: 'unlocked', worktree: w.root } : null;
}

const TOKEN = /"([^"\n]*)"|'([^'\n]*)'|([^\s"';&|()<>=]+)/g;
/** 指令與它實際執行的目錄（相對 worktree 根）：prestart 步驟有自己的 cwd，其餘跟著服務的 cwd。 */
const commands = (svc) => [
  { cmd: svc.cmd, cwd: svc.cwd },
  ...[svc.prestart ?? []].flat().map((x) => (typeof x === 'string' ? { cmd: x } : { cmd: x?.cmd, cwd: x?.cwd })),
  ...[svc.worktreeInit?.run ?? []].flat().map((cmd) => ({ cmd, cwd: svc.cwd })),
].filter((c) => typeof c.cmd === 'string');

/** 指令裡直接呼叫的相對腳本，回傳絕對路徑；跟著 `cd <目錄>` 走（不理會 subshell 範圍）。 */
function relativeScripts(cmd, dir) {
  const out = [];
  let cd = false, end = 0, prev;
  for (const m of cmd.matchAll(TOKEN)) {
    const word = m[1] ?? m[2] ?? m[3];
    const newCommand = /[;&|()\n]/.test(cmd.slice(end, m.index));
    const atCommand = prev === undefined || newCommand || ['then', 'do', 'else', '{', '!'].includes(prev);
    end = m.index + m[0].length;
    prev = word;
    if (cd && !newCommand) dir = path.resolve(dir, word);
    else if (!path.isAbsolute(word) && !/^[-~]|[*?{}$%]/.test(word) && SCRIPT_EXT.has(path.extname(word).toLowerCase())) out.push(path.resolve(dir, word));
    cd = atCommand && word === 'cd'; // 當引數的 cd（echo cd x）不切目錄
  }
  return out;
}

/** 服務設定裡會被當成指令或路徑的字串。 */
const configStrings = (svc) => [svc.cmd, svc.cwd, ...[svc.prestart ?? []].flat().map((x) => (typeof x === 'string' ? x : x?.cmd)), ...[svc.worktreeInit?.run ?? []].flat(), ...Object.values(svc.env ?? {})]
  .filter((x) => typeof x === 'string' && !x.includes('${service:'));

function scriptText(p) {
  if (!SCRIPT_EXT.has(path.extname(p).toLowerCase())) return null;
  try {
    const st = fs.statSync(p);
    return st.isFile() && st.size <= SCRIPT_MAX ? fs.readFileSync(p, 'utf8').replace(/^\s*(#|\/\/|REM\s|::).*$/gim, '') : null;
  } catch { return null; }
}

/**
 * @param {Record<string,object>} services 設定檔的 services
 * @param {{home?:string, worktreeOf?:(key:string, svc:object)=>string|undefined}} [opts] worktreeOf 是服務實際使用的工作區；沒有就不掃相對腳本
 * @returns {{service:string, path:string, status:'missing'|'unlocked', worktree?:string, via?:string}[]} via 是寫著這個路徑的腳本
 */
export function scanPathRefs(services, { home = os.homedir(), worktreeOf } = {}) {
  const out = [];
  for (const [service, svc] of Object.entries(services ?? {})) {
    const seen = new Set();
    const visit = (p, via) => {
      if (seen.has(p)) return;
      seen.add(p);
      const hit = check(p, home, !!via);
      if (hit) out.push({ service, path: p, ...hit, ...(via ? { via } : {}) });
    };
    const direct = configStrings(svc).flatMap((s) => extractPaths(s, home));
    for (const p of direct) visit(p);
    const root = worktreeOf?.(service, svc);
    const relative = root ? commands(svc).flatMap((c) => relativeScripts(c.cmd, path.join(root, c.cwd || ''))) : [];
    for (const p of new Set([...direct, ...relative])) { const text = scriptText(p); if (text !== null) for (const q of extractPaths(text, home)) visit(q, p); }
  }
  return out;
}
