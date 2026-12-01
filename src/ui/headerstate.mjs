/**
 * 頁首狀態膠囊與 popover 的純邏輯（不碰 DOM，方便測試）。
 * level：ok＝正常、warn＝需注意、bad＝異常、off＝未啟用／未執行。
 */
import { t } from './i18n.mjs';

/** 憑證剩餘天數 ≤ 此值顯示警告色；≤ CERT_BAD_DAYS 顯示異常色。 */
export const CERT_WARN_DAYS = 14;
export const CERT_BAD_DAYS = 3;

/** @param {{enabled:boolean, phase?:string, https:{listening:boolean,error?:string}, http:{listening:boolean,error?:string}}} p */
export function proxyPill(p) {
  if (!p.enabled) return { text: t('pillt.proxyOff'), level: 'off' };
  if (p.https.error || p.http.error || p.phase === 'error') return { text: t('pillt.proxyBad'), level: 'bad' };
  if (p.phase === 'starting') return { text: t('pillt.proxyStarting'), level: 'warn' };
  if (!p.https.listening && !p.http.listening) return { text: t('pillt.proxyIdle'), level: 'warn' };
  return { text: 'Proxy', level: 'ok' };
}

/** 沒有憑證資訊（代理停用或尚未申請）回傳 null，頁首不顯示這顆膠囊。 */
export function certPill(p) {
  if (!p.enabled) return null;
  if (p.certError) return { text: t('pillt.certBad'), level: 'bad' };
  if (!p.cert) return null;
  const d = p.cert.daysLeft;
  if (d < 0) return { text: t('pillt.certExpired'), level: 'bad' };
  const level = d <= CERT_BAD_DAYS ? 'bad' : d <= CERT_WARN_DAYS || p.acmeEnv === 'staging' ? 'warn' : 'ok';
  return { text: t('pillt.certDays', { n: d }), level };
}

/**
 * worktree 來源的狀況（純資料）：kind 為 none（沒有來源，服務無法啟動）、stale（Orca 這次失敗、沿用舊清單）、badRepos（repos 設定有問題）、
 * git（Orca 不可用、改用設定的 repos；不是錯誤）；一切正常回 null。sig 是原因簽章，用來記住「已關閉的通知」，原因變了就再提示。
 * @param {{worktreeSource?:string, orcaError?:string|null, orcaMissing?:string|null, orcaStale?:string|null, repoErrors?:string[]}} s /api/state
 * @returns {{kind:string, level:'ok'|'warn', sig:string}|null}
 */
export function worktreeIssue(s) {
  const bad = s.repoErrors || [];
  const kind = s.worktreeSource === 'none' ? 'none' : s.orcaStale ? 'stale' : bad.length ? 'badRepos' : s.worktreeSource === 'git' ? 'git' : null;
  if (!kind) return null;
  return { kind, level: kind === 'git' ? 'ok' : 'warn', sig: JSON.stringify([kind, s.orcaMissing || s.orcaError || s.orcaStale || '', bad]) };
}

/** worktree 來源膠囊：正常（Orca 可用）不顯示；用 git 來源是綠點；沒有來源、清單過期、repos 有問題是橘點。 */
export function worktreePill(s) {
  const i = worktreeIssue(s);
  return i && { text: t(`pillt.wt.${i.kind}`), level: i.level };
}

/** 跑在已被刪除的 worktree 的服務（伺服器標 worktreeMissing）。 */
export const goneServices = (s) => (s.services || []).filter((x) => x.worktreeMissing);

/** 頁首彙總膠囊：有服務跑在已刪除的 worktree 時顯示橘色，沒有就回 null（不佔版面）。 */
export function gonePill(s) {
  const n = goneServices(s).length;
  return n ? { text: t('pillt.gone', { n }), level: 'warn' } : null;
}

/** 沒有容器服務（machine 為 null）時回傳 null。 */
export function machinePill(m) {
  if (!m) return null;
  const name = m.engine === 'docker' ? 'Docker' : 'Podman';
  if (m.busy) return { text: `${name} ${m.busy === 'starting' ? t('pillt.starting') : t('pillt.stopping')}`, level: 'warn' };
  if (m.error) return { text: t('pillt.machineBad', { name }), level: 'bad' };
  return m.running ? { text: name, level: 'ok' } : { text: t('pillt.machineOff', { name }), level: 'off' };
}

/**
 * 版本提示膠囊（優先序：需重啟伺服器 > 新版 > 介面已更新 > 檢查失敗）；沒有要說的回傳 null（不佔版面）。
 * uiStale：頁面載入後伺服器的介面資產已換新（不需重啟，重新整理即可）；這項與版本檢查是否停用無關。
 */
export function updatePill(u, uiStale = false) {
  if (canRestartServer(u)) return { text: t('pillt.needRestart'), level: 'warn' };
  if (u?.enabled && u.updateAvailable) return { text: t('pillt.newVersion', { v: u.remote }), level: 'warn' };
  if (uiStale) return { text: t('pillt.uiUpdated'), level: 'ok' };
  if (u?.enabled && u.showError) return { text: t('pillt.checkFailed'), level: 'off' };
  return null;
}

/**
 * 版本膠囊 popover 的內容描述（純資料，index.html 負責轉成 HTML）：title 與 steps（步驟文字，code 以 {code} 標記由呼叫端處理）。
 * 三種更新提示：介面已換新（重新整理）、需要重啟 devhub 伺服器（服務不受影響）、新版尚未安裝（先更新 plugin；依 u.restart 說明要不要重啟）。
 * @returns {{title:string, note:string, reload:boolean}|null}
 */
export function updateNote(u, uiStale = false) {
  if (canRestartServer(u)) return { title: t('note.restartTitle'), note: t(u.restartNeeded ? 'note.restartBody' : 'note.restartVerBody'), reload: false };
  if (u?.enabled && u.updateAvailable) return { title: t('pillt.newVersion', { v: u.remote }), note: u.restart === 'none' ? t('note.noRestart') : t('note.needsRestart'), reload: false };
  if (uiStale) return { title: t('pillt.uiUpdated'), note: t('note.uiUpdated'), reload: true };
  return null;
}

/**
 * 是否需要重啟 devhub 伺服器（頁首「需重啟伺服器」膠囊與 popover 的「立即重啟」都看這裡）：已安裝的新版含核心變更（restartNeeded）、
 * 來源已更新但執行中的仍是舊版（restartOnly），或已安裝的版本與執行中的不同。
 * 最後一項涵蓋「核心相同」：伺服器只把介面換成新版，不會標 restartNeeded，但執行中的伺服器仍是舊版（例如執行 0.17.0、已安裝 0.19.0）。
 * 伺服器回報的 installed 不會比執行中的舊（assets.mjs 只看不舊於執行中版本的目錄），所以不同就是較新。
 */
export const canRestartServer = (u) => !!(u?.enabled && (u.restartNeeded || u.restartOnly || (u.installed && u.local && u.installed !== u.local)));

/** 重啟後新伺服器是否就緒：GET /api/server 有回應且 startedAt 與重啟前不同（舊伺服器還在時 startedAt 相同）。 */
export const serverRestarted = (before, cur) => !!(cur?.devhub && before?.startedAt != null && cur.startedAt != null && cur.startedAt !== before.startedAt);

const REPO_URL = 'https://github.com/vantist/DevHub';
/** 某版的 GitHub Release 頁。 */
export const releaseUrl = (v) => `${REPO_URL}/releases/tag/v${v}`;
/** 官網更新紀錄頁（lang：zh／en）；給版本就帶該版的錨點。 */
export const changelogUrl = (lang = 'zh', v = null) => `https://devhub.vantist.dev/${lang === 'en' ? 'en/' : ''}changelog/${v ? `#v${String(v).replace(/\./g, '-')}` : ''}`;

const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** 更新內容裡可以成為連結的目標：只限 DevHub repo 的 commit、PR、Release 與檔案；其他網址一律只留文字（避免遠端 CHANGELOG 夾帶任意連結）。 */
const SAFE_LINK = /^https:\/\/github\.com\/vantist\/DevHub\/(commit\/[0-9a-f]{7,40}|pull\/\d+|releases\/tag\/v[\w.-]+|blob\/main\/[^\s"'<>&]+)$/;
/** 站內相對路徑（docs/…）當作 repo 檔案；其餘原樣交給 SAFE_LINK 判斷。 */
const linkTarget = (h) => (/^[^:]*$/.test(h) && !h.startsWith('#') ? `${REPO_URL}/blob/main/${h}` : h);
const inline = (s) => {
  // 先遮罩行內程式碼（比照 sitegen.mjs），程式碼裡的 [..](..)、(#N)、** 才不會被當成標記
  const codes = [];
  const masked = String(s).replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(`<code>${escHtml(c)}</code>`) - 1}\u0000`);
  return escHtml(masked)
    .replace(/\[([^\]]+)\]\(([^)\s]*)\)/g, (_, t, h) => (SAFE_LINK.test(linkTarget(h)) ? `<a href="${linkTarget(h)}" target="_blank" rel="noopener noreferrer">${t}</a>` : t))
    .replace(/\(#(\d+)\)/g, (_, n) => `(<a href="${REPO_URL}/pull/${n}" target="_blank" rel="noopener noreferrer">#${n}</a>)`)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/\u0000(\d+)\u0000/g, (_, i) => codes[i]);
};
/**
 * CHANGELOG 一版的 markdown 轉成安全的 HTML（先跳脫再加標記）：列點、段落、粗體、行內程式碼、連結（只允許 DevHub repo 的 commit／PR／Release／檔案，其餘只留文字）、
 * 條目尾端的 `(#PR編號)`（執行期沒有 git，連到 PR 頁；網站建置時才解析成 commit）；程式碼區塊以 pre 呈現。
 */
export function changeHtml(body) {
  const out = [];
  let list = false, fence = null;
  const close = () => { if (list) { out.push('</ul>'); list = false; } };
  for (const line of String(body ?? '').split(/\r?\n/)) {
    if (fence) { if (line.startsWith('```')) { out.push(`<pre>${escHtml(fence.join('\n'))}</pre>`); fence = null; } else fence.push(line); continue; }
    if (line.startsWith('```')) { close(); fence = []; continue; }
    const li = /^- (.*)$/.exec(line);
    if (li) { if (!list) { out.push('<ul>'); list = true; } out.push(`<li>${inline(li[1])}</li>`); continue; }
    close();
    if (line.trim()) out.push(`<p>${inline(line.trim())}</p>`);
  }
  close();
  return out.join('');
}

/**
 * popover 開關狀態機：state 為目前開著的 id 或 null。
 * restoreFocus：是否要把焦點還給觸發按鈕（只有 Esc 需要；點外面或點觸發鈕本身不需要）。
 * @param {string|null} state
 * @param {{type:'toggle',id:string}|{type:'escape'}|{type:'outside'}|{type:'close'}} ev
 */
export function popReduce(state, ev) {
  if (ev.type === 'toggle') return { open: state === ev.id ? null : ev.id, restoreFocus: false };
  if (ev.type === 'escape') return { open: null, restoreFocus: state !== null };
  return { open: null, restoreFocus: false };
}
