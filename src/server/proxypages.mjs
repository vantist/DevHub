// 代理自己輸出的說明頁（沒有對應路由、後端連不上）。零依賴、自含（不載入外部資源），瀏覽器依 Accept-Language 顯示四語系；
// 字串在本檔的最小字典，不經管理介面的 ui/i18n（那是介面資產，不屬於核心）。非 HTML 請求不走這裡，維持簡短文字。
import { createHash } from 'node:crypto';

/** Accept-Language → 'zh-TW'｜'en'｜'ja'｜'ko'：依 q 值由高到低，任何中文歸 zh-TW，都不認得用 en（與管理介面同規則）。 */
export function pickLang(header = '') {
  const list = String(header).split(',').map((p, i) => {
    const [tag, ...ps] = p.trim().split(';');
    const q = Number(ps.map((x) => x.trim()).find((x) => x.startsWith('q='))?.slice(2) ?? 1);
    return { tag: tag.toLowerCase(), q: Number.isFinite(q) ? q : 0, i };
  }).filter((x) => x.tag && x.q > 0).sort((a, b) => b.q - a.q || a.i - b.i);
  for (const { tag } of list) {
    if (tag.startsWith('zh')) return 'zh-TW';
    if (tag.startsWith('ja')) return 'ja';
    if (tag.startsWith('ko')) return 'ko';
    if (tag.startsWith('en')) return 'en';
  }
  return 'en';
}

const SEP = { 'zh-TW': '：', ja: '：', en: ': ', ko: ': ' };
const HTML_LANG = { 'zh-TW': 'zh-Hant-TW', en: 'en', ja: 'ja', ko: 'ko' };

const DICT = {
  'zh-TW': {
    noRouteTitle: '這個路徑沒有對應的服務', noRouteLead: '{path} 沒有任何服務接手。',
    services: '目前的服務', empty: '還沒有設定任何服務。',
    add: '新增服務', addHow: '開啟 devhub 管理介面，按「新增服務」，填入路徑（例如 /api）與 port，儲存後重新整理本頁。',
    adminOff: '管理介面在 /devhub/，但目前不允許經代理網域開啟。請先從本機 {url} 開啟，到頁首「設定」勾選「允許經代理網域（/devhub/）開啟管理介面」（或執行 devhub server proxy-admin on），之後就能用 /devhub/。',
    admin: '開啟管理介面', adminLocal: '也可從本機開啟：{url}',
    running: '執行中', starting: '啟動中', stopping: '停止中', building: '建置中', stopped: '未啟動', unknown: '未知',
    errUnreachable: '後端沒有回應', errTimeout: '後端逾時沒有回應', state: '狀態', backend: '後端',
    errHint: '服務可能還沒啟動，或正在重啟。到 devhub 啟動它後重新整理本頁。', errAction: '開啟 devhub 啟動服務',
    errHintPoll: '服務可能還沒啟動，或正在重啟。按下方按鈕確認後啟動；本頁會自動偵測，服務可連線就轉過去。',
    st_starting: '啟動中（程序已啟動，port 尚未監聽）', st_unavailable: '無法取得',
    st_external: '上游未啟動（只轉送的路由，不由 devhub 啟動）', errHintExternal: '這條路由只負責轉送，上游程式不由 devhub 啟動。請自行啟動上游；本頁會自動偵測，可連線就轉過去。',
    p_waiting: '等待服務啟動…', p_starting: '啟動中，等待 port 開始監聽…', p_building: '建置中…', p_stopping: '停止中…', p_ready: '服務已可連線，正在轉過去…',
    p_failed: '啟動失敗', p_gaveup: '已停止自動偵測，重新整理本頁再試。', viewLog: '看 Log',
  },
  en: {
    noRouteTitle: 'No service on this path', noRouteLead: 'Nothing is serving {path}.',
    services: 'Current services', empty: 'No services are configured yet.',
    add: 'Add a service', addHow: 'Open the devhub admin UI, choose “Add service”, enter a path (for example /api) and a port, save, then reload this page.',
    adminOff: 'The admin UI lives at /devhub/, but opening it through the proxy domain is turned off. Open it locally at {url}, tick “Allow opening the admin UI through the proxy host (/devhub/)” under Settings in the header (or run devhub server proxy-admin on), and /devhub/ will work.',
    admin: 'Open the admin UI', adminLocal: 'Or open it locally: {url}',
    running: 'Running', starting: 'Starting', stopping: 'Stopping', building: 'Building', stopped: 'Stopped', unknown: 'Unknown',
    errUnreachable: 'the backend is not responding', errTimeout: 'the backend timed out', state: 'Status', backend: 'Backend',
    errHint: 'The service may not be started yet, or is restarting. Start it in devhub, then reload this page.', errAction: 'Open devhub to start the service',
    errHintPoll: 'The service may not be started yet, or is restarting. Use the button below to start it; this page keeps checking and opens the service as soon as it responds.',
    st_starting: 'Starting (process is up, port not listening yet)', st_unavailable: 'unavailable',
    st_external: 'Upstream is down (forward-only route, not started by devhub)', errHintExternal: 'This route only forwards requests; devhub does not start the upstream program. Start the upstream yourself; this page keeps checking and opens it as soon as it responds.',
    p_waiting: 'Waiting for the service to start…', p_starting: 'Starting, waiting for the port to listen…', p_building: 'Building…', p_stopping: 'Stopping…', p_ready: 'The service is up, opening it…',
    p_failed: 'Failed to start', p_gaveup: 'Stopped checking automatically. Reload this page to try again.', viewLog: 'View log',
  },
  ja: {
    noRouteTitle: 'このパスに対応するサービスがありません', noRouteLead: '{path} を受け持つサービスはありません。',
    services: '現在のサービス', empty: 'サービスがまだ設定されていません。',
    add: 'サービスの追加', addHow: 'devhub の管理画面を開き、「サービスを追加」でパス（例：/api）と port を入力して保存し、このページを再読み込みしてください。',
    adminOff: '管理画面は /devhub/ にありますが、プロキシドメイン経由で開く設定が無効です。まずローカルの {url} で開き、ヘッダーの「設定」で「プロキシドメイン（/devhub/）経由で管理画面を開けるようにする」をオンにして（または devhub server proxy-admin on を実行）ください。以後 /devhub/ が使えます。',
    admin: '管理画面を開く', adminLocal: 'ローカルからも開けます：{url}',
    running: '実行中', starting: '起動中', stopping: '停止中', building: 'ビルド中', stopped: '停止', unknown: '不明',
    errUnreachable: 'バックエンドが応答しません', errTimeout: 'バックエンドがタイムアウトしました', state: '状態', backend: 'バックエンド',
    errHint: 'サービスがまだ起動していないか、再起動中の可能性があります。devhub で起動してから、このページを再読み込みしてください。', errAction: 'devhub を開いてサービスを起動',
    errHintPoll: 'サービスがまだ起動していないか、再起動中の可能性があります。下のボタンから起動してください。このページは自動で確認を続け、サービスに接続できしだい開きます。',
    st_starting: '起動中（プロセスは起動済み、port はまだ待ち受けていません）', st_unavailable: '取得できません',
    st_external: 'アップストリーム未起動（転送専用ルート。devhub は起動しません）', errHintExternal: 'このルートは転送のみを行い、アップストリームのプログラムは devhub が起動するものではありません。アップストリームをご自身で起動してください。このページは自動で確認を続け、接続できしだい開きます。',
    p_waiting: 'サービスの起動を待っています…', p_starting: '起動中、port の待ち受けを待っています…', p_building: 'ビルド中…', p_stopping: '停止中…', p_ready: 'サービスに接続できました。開いています…',
    p_failed: '起動に失敗しました', p_gaveup: '自動確認を終了しました。このページを再読み込みしてやり直してください。', viewLog: 'Log を見る',
  },
  ko: {
    noRouteTitle: '이 경로에 해당하는 서비스가 없습니다', noRouteLead: '{path}을(를) 처리하는 서비스가 없습니다.',
    services: '현재 서비스', empty: '아직 설정된 서비스가 없습니다.',
    add: '서비스 추가', addHow: 'devhub 관리 화면을 열어 “서비스 추가”에서 경로(예: /api)와 port를 입력해 저장한 뒤 이 페이지를 새로 고치세요.',
    adminOff: '관리 화면은 /devhub/에 있지만 프록시 도메인으로 여는 설정이 꺼져 있습니다. 먼저 로컬 {url}로 열어 헤더의 “설정”에서 “프록시 도메인(/devhub/)으로 관리 화면 열기 허용”을 켜거나(또는 devhub server proxy-admin on 실행) 하면 /devhub/를 쓸 수 있습니다.',
    admin: '관리 화면 열기', adminLocal: '로컬에서도 열 수 있습니다: {url}',
    running: '실행 중', starting: '시작 중', stopping: '중지 중', building: '빌드 중', stopped: '중지됨', unknown: '알 수 없음',
    errUnreachable: '백엔드가 응답하지 않습니다', errTimeout: '백엔드가 시간 초과되었습니다', state: '상태', backend: '백엔드',
    errHint: '서비스가 아직 시작되지 않았거나 재시작 중일 수 있습니다. devhub에서 시작한 뒤 이 페이지를 새로 고치세요.', errAction: 'devhub를 열어 서비스 시작',
    errHintPoll: '서비스가 아직 시작되지 않았거나 재시작 중일 수 있습니다. 아래 버튼으로 시작하세요. 이 페이지는 계속 확인하다가 서비스에 연결되면 바로 엽니다.',
    st_starting: '시작 중(프로세스는 실행 중, port는 아직 수신 대기 전)', st_unavailable: '확인할 수 없음',
    st_external: '업스트림 미실행(전달 전용 라우트, devhub가 시작하지 않음)', errHintExternal: '이 라우트는 요청을 전달만 하며, 업스트림 프로그램은 devhub가 시작하지 않습니다. 업스트림을 직접 시작하세요. 이 페이지는 계속 확인하다가 연결되면 바로 엽니다.',
    p_waiting: '서비스 시작을 기다리는 중…', p_starting: '시작 중, port 수신 대기를 기다리는 중…', p_building: '빌드 중…', p_stopping: '중지 중…', p_ready: '서비스에 연결되었습니다. 여는 중…',
    p_failed: '시작하지 못했습니다', p_gaveup: '자동 확인을 멈췄습니다. 이 페이지를 새로 고쳐 다시 시도하세요.', viewLog: 'Log 보기',
  },
};

/**
 * 後端沒回應頁的自動偵測（以 toString 內嵌進頁面，所以必須自含、不引用外部變數；測試直接以假的 window 呼叫）。
 * - 對本頁網址送 GET 並帶 `X-Devhub-Probe: 1`：代理自己回 JSON（不轉給後端，見 proxy.mjs），回應不是探測格式＝路由變了，重新整理
 * - 可連線 → 重新整理（＝轉到實際服務）；有啟動失敗 → 顯示原因與「看 Log」並停止；其他狀態顯示進度
 * - 間隔 1 秒起每次 ×1.5、最多 10 秒，狀態一變就回到 1 秒；分頁在背景時 30 秒一次，切回立即檢查；15 分鐘後停止
 * - 1 分鐘內最多自動重新整理 3 次（後端接受連線卻一直出錯時，不會無限重整打後端）
 */
export function pollPage(w) {
  const doc = w.document, d = doc.getElementById('dh').dataset, st = doc.getElementById('dhs'), cur = doc.getElementById('dhst'), lg = doc.getElementById('dhl'), btn = doc.getElementById('dhb');
  const enc = encodeURIComponent, now = () => Date.now(), stopAt = now() + 15 * 60000, t0 = Number(d.t0), RK = 'devhub.probeReloads';
  if (btn) btn.href = `${d.admin}#launch=${enc(d.key)}&back=${enc(w.location.href)}`;
  let n = 0, last = null, timer = null, busy = false, done = false;
  const say = (k, extra) => { st.textContent = d[k] + (extra ? d.sep + extra : ''); };
  const reload = () => {
    done = true;
    let r = [];
    try { r = JSON.parse(w.sessionStorage.getItem(RK) || '[]').filter((x) => now() - x < 60000); } catch { /* 沒有 sessionStorage：照樣重新整理 */ }
    if (r.length >= 3) return say('p_gaveup');
    try { w.sessionStorage.setItem(RK, JSON.stringify([...r, now()])); } catch { /* 同上 */ }
    w.location.reload();
  };
  const schedule = () => {
    if (done) return;
    if (now() > stopAt) { done = true; return say('p_gaveup'); }
    timer = w.setTimeout(tick, doc.hidden ? 30000 : Math.min(1000 * 1.5 ** n++, 10000));
  };
  async function tick() {
    timer = null;
    if (busy || done) return;
    busy = true;
    try {
      const r = await w.fetch(w.location.href, { headers: { 'X-Devhub-Probe': '1' }, cache: 'no-store', credentials: 'same-origin' });
      if (r.headers.get('X-Devhub-Probe') !== '1') return reload();
      const j = await r.json();
      if (j.reachable) { say('p_ready'); return reload(); }
      // ponytail: 只認頁面產生前 2 分鐘內的失敗（確認啟動後立刻跳回本頁，程序可能在本頁載入前就結束）；更早的失敗當作舊事，繼續等
      if (j.failed && j.failed.at > t0 - 120000) {
        done = true; say('p_failed', j.failed.error); st.className = 'ps warn'; cur.textContent = d.p_failed;
        lg.href = `${d.admin}#log=${enc(d.key)}`; lg.hidden = false;
        return;
      }
      if (j.state !== last) { last = j.state; n = 0; if (d[`s_${j.state}`]) cur.textContent = d[`s_${j.state}`]; }
      say(['starting', 'building', 'stopping'].includes(j.state) ? `p_${j.state}` : 'p_waiting');
    } catch { /* 網路暫時中斷：照退避繼續 */ } finally { busy = false; schedule(); }
  }
  doc.addEventListener('visibilitychange', () => { if (!doc.hidden && timer !== null) { w.clearTimeout(timer); n = 0; tick(); } });
  say('p_waiting');
  schedule();
}
const POLL_JS = `(${pollPage.toString()})(window)`;
const POLL_HASH = createHash('sha256').update(POLL_JS).digest('base64');

/** 說明頁的回應標頭：自含頁面，不載入外部資源；唯一允許的腳本是內嵌的自動偵測（以雜湊鎖定內容），只能連回同源；不快取（內容隨服務狀態變）。 */
export const PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${POLL_HASH}'; connect-src 'self'; base-uri 'none'; form-action 'none'`,
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  Vary: 'Accept, Accept-Language',
};

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fill = (s, p = {}) => s.replace(/\{(\w+)\}/g, (m, k) => (k in p ? p[k] : m));

// 樣式沿用管理介面的設計 token（淺色／深色、系統字體、同一組色彩），但內嵌，頁面不依賴任何外部檔案
const STYLE = `:root{color-scheme:light dark;--bg:#f3f4f7;--surface:#fff;--surface-2:#eaecf1;--ink:#12151b;--ink-2:#434a58;--line:#d7dbe3;--accent:#3347d6;--accent-ink:#fff;--ok:#0b7a4d;--warn:#8f5200}
@media(prefers-color-scheme:dark){:root{--bg:#0d0f13;--surface:#161a21;--surface-2:#1d222b;--ink:#eef0f4;--ink-2:#b6bcc8;--line:#272d38;--accent:#9aa8ff;--accent-ink:#0b0f2a;--ok:#54d89a;--warn:#f2b45a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.7 -apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif}
main{max-width:36rem;margin:0 auto;padding:clamp(2rem,12vh,6rem) clamp(1rem,4vw,1.5rem)}
h1{font-size:clamp(1.4rem,1.1rem + 1.2vw,2rem);line-height:1.25;letter-spacing:-.02em;margin:0 0 .5rem}h2{font-size:1rem;margin:1.8rem 0 .5rem}
p{margin:.4rem 0;color:var(--ink-2)}code{font:.9em ui-monospace,"SF Mono",Menlo,Consolas,monospace;background:var(--surface-2);padding:.1em .4em;border-radius:4px;overflow-wrap:anywhere}
ul{list-style:none;margin:0;padding:0;background:var(--surface);border:1px solid var(--line);border-radius:12px;overflow:hidden}
li{display:flex;justify-content:space-between;gap:1rem;align-items:center;padding:.6rem .9rem;border-top:1px solid var(--line)}li:first-child{border-top:0}
li a,a.lk{color:var(--accent);text-decoration:none;font-weight:600;overflow-wrap:anywhere}li a:hover{text-decoration:underline}
.ps{color:var(--ink);font-weight:600}.ps.warn{color:var(--warn)}.st{font-size:.8rem;color:var(--ink-2);white-space:nowrap}.st.ok{color:var(--ok)}.st.warn{color:var(--warn)}
a.b{display:inline-block;margin-top:.8rem;padding:.5em 1.1em;background:var(--accent);color:var(--accent-ink);border-radius:8px;text-decoration:none;font-weight:600}
a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}`;

const page = (lang, title, body) => `<!doctype html><html lang="${HTML_LANG[lang]}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>${STYLE}</style><main>${body}</main></html>`;

/** 後端位址 host:port（IPv6 加方括號）。 */
const upstreamOf = ({ upstream = '127.0.0.1', port }) => `${upstream.includes(':') ? `[${upstream}]` : upstream}:${port}`;

const STATE_CLASS = { running: 'ok', starting: 'warn', stopping: 'warn', building: 'warn' };
/** 服務狀態碼 → 語系文字；不認得的狀態顯示「未知」（不原樣輸出內部值）。 */
const KNOWN = new Set(['running', 'starting', 'stopping', 'building', 'stopped']);
const stateText = (d, s) => (KNOWN.has(s) ? d[s] : d.unknown);

/**
 * 沒有對應路由的說明頁：列出目前的服務路徑與狀態（可點擊）、管理介面連結與新增服務的做法。
 * 只列路徑、名稱與狀態，不含 port、環境變數或設定值；只列這個主機與這個 listener 上比對得到的服務（宣告了 host 的服務只在該主機名稱上列出，額外網域只列宣告它的服務）。
 * @param {{path:string, host:string, table:{services:object[], domains?:string[]}, states:Record<string,string>, lang:string, adminUrl:string, adminViaProxy?:boolean, listenPort?:number|null, adminHref?:string}} o adminViaProxy=false（server.adminViaProxy 關閉）時不放 /devhub/ 連結，只提示本機網址；
 *   listenPort：請求進來的額外 listener（主 listener 為 null）；adminHref：管理介面入口（額外網域與額外 listener 上用主網域的絕對網址）
 */
export function noRoutePage({ path, host, table, states = {}, lang, adminUrl, adminViaProxy = true, listenPort = null, adminHref = '/devhub/' }) {
  const d = DICT[lang] || DICT.en;
  const reqHost = String(host || '').replace(/:\d+$/, '').toLowerCase();
  const isolated = (table.domains || []).includes(reqHost);
  const rows = table.services
    .filter((s) => s.path && (s.listen ?? null) === listenPort && (s.host ? s.host === reqHost : !isolated))
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((s) => `<li><a href="${esc(s.path)}/">${esc(s.path)}</a><span class="st ${STATE_CLASS[states[s.key]] || ''}">${esc(s.key)}・${esc(stateText(d, states[s.key]))}</span></li>`);
  return page(lang, d.noRouteTitle, `<h1>${esc(d.noRouteTitle)}</h1>
<p>${fill(esc(d.noRouteLead), { path: `<code>${esc(String(path).slice(0, 120))}</code>` })}</p>
<h2>${esc(d.services)}</h2>${rows.length ? `<ul>${rows.join('')}</ul>` : `<p>${esc(d.empty)}</p>`}
<h2>${esc(d.add)}</h2><p>${esc(d.addHow)}</p>
${adminBlock(d, adminViaProxy, adminUrl, d.admin, true, adminHref)}`);
}

/** 管理介面入口：允許經代理開啟時給按鈕加本機網址；關閉時（/devhub/ 會回 404）只提示本機網址。 */
const adminBlock = (d, viaProxy, adminUrl, label, withLocal = true, href = '/devhub/') => viaProxy
  ? `<a class="b" href="${esc(href)}">${esc(label)}</a>${withLocal ? `\n<p>${fill(esc(d.adminLocal), { url: `<code>${esc(adminUrl)}</code>` })}</p>` : ''}`
  : `<p>${fill(esc(d.adminOff), { url: `<code>${esc(adminUrl)}</code>` })}</p>`;

/**
 * 後端連不上的錯誤說明頁。
 * poll=true（GET 且後端連不上，不含逾時）時加上自動偵測（pollPage）：按鈕帶本頁網址到管理介面確認啟動，啟動後本頁偵測到可連線就轉到服務。
 * 逾時（504）與非 GET 不偵測：後端其實接受連線，自動重新整理只會再等一次逾時；非 GET 重新整理會重送表單。
 * @param {{key:string, upstream?:string, port:number, status:number, code:string, state?:string|null}} i state 為狀態碼（starting、stopped、stopping、building…），沒有就顯示「無法取得」；upstream 為上游位址（預設 127.0.0.1）
 * @param {{adminUrl?:string, adminViaProxy?:boolean, adminHref?:string, poll?:boolean, now?:number}} [o] now：產生頁面的時間（伺服器時鐘），用來判斷啟動失敗是不是這次的；adminHref 見 noRoutePage
 */
export function errorPage(i, lang, { adminUrl = '', adminViaProxy = true, adminHref = '/devhub/', poll = false, now = Date.now() } = {}) {
  const d = DICT[lang] || DICT.en;
  const why = i.status === 504 ? d.errTimeout : d.errUnreachable;
  // external：只轉送的路由，上游不是 devhub 啟動的，沒有「到管理介面啟動」；可連線時照樣自動轉過去
  const ext = i.state === 'external';
  const state = ext ? d.st_external : i.state === 'starting' ? d.st_starting : i.state ? stateText(d, i.state) : d.st_unavailable;
  const head = `<h1>${esc(i.key)}${SEP[lang]}${esc(why)}</h1>
<p>${esc(d.state)}${SEP[lang]}<strong id="dhst">${esc(state)}</strong>　${esc(d.backend)}${SEP[lang]}<code>${esc(upstreamOf(i))}</code>${SEP[lang] === '：' ? `　（${esc(i.code)}）` : ` (${esc(i.code)})`}</p>`;
  if (!poll || i.status === 504) return page(lang, `${i.key}: ${why}`, `${head}
<p>${esc(ext ? d.errHintExternal : d.errHint)}</p>
${ext ? '' : adminBlock(d, adminViaProxy, adminUrl, d.errAction, false, adminHref)}`);
  // 管理介面入口：允許經代理開啟用 /devhub/，否則用本機網址（/devhub/ 會回 404）；確認與啟動都在管理介面，不在本頁（本頁在服務的網域下，不能呼叫管理 API）
  const admin = adminViaProxy ? adminHref : `${String(adminUrl).replace(/\/+$/, '')}/`;
  const data = { key: i.key, t0: now, admin, sep: SEP[lang], ...Object.fromEntries(['p_waiting', 'p_starting', 'p_building', 'p_stopping', 'p_ready', 'p_failed', 'p_gaveup'].map((k) => [k, d[k]])), s_stopped: d.stopped, s_starting: d.st_starting, s_building: d.building, s_stopping: d.stopping };
  return page(lang, `${i.key}: ${why}`, `${head}
<p>${esc(ext ? d.errHintExternal : d.errHintPoll)}</p>
<p id="dhs" class="ps" role="status" aria-live="polite"></p><p><a id="dhl" class="lk" hidden>${esc(d.viewLog)}</a></p>
${ext ? '' : `<a class="b" id="dhb" href="${esc(admin)}">${esc(d.errAction)}</a>${adminViaProxy ? '' : `\n<p>${fill(esc(d.adminOff), { url: `<code>${esc(adminUrl)}</code>` })}</p>`}`}
<div id="dh" hidden ${Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')}></div>
<script>${POLL_JS}</script>`);
}
