// 代理自己輸出的說明頁（沒有對應路由、後端連不上）。零依賴、自含（不載入外部資源），瀏覽器依 Accept-Language 顯示四語系；
// 字串在本檔的最小字典，不經管理介面的 ui/i18n（那是介面資產，不屬於核心）。非 HTML 請求不走這裡，維持簡短文字。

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
    st_starting: '啟動中（程序已啟動，port 尚未監聽）', st_unavailable: '無法取得',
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
    st_starting: 'Starting (process is up, port not listening yet)', st_unavailable: 'unavailable',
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
    st_starting: '起動中（プロセスは起動済み、port はまだ待ち受けていません）', st_unavailable: '取得できません',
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
    st_starting: '시작 중(프로세스는 실행 중, port는 아직 수신 대기 전)', st_unavailable: '확인할 수 없음',
  },
};

/** 說明頁的回應標頭：自含頁面，不執行任何腳本、不載入外部資源；不快取（內容隨服務狀態變）。 */
export const PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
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
li a{color:var(--accent);text-decoration:none;font-weight:600;overflow-wrap:anywhere}li a:hover{text-decoration:underline}
.st{font-size:.8rem;color:var(--ink-2);white-space:nowrap}.st.ok{color:var(--ok)}.st.warn{color:var(--warn)}
a.b{display:inline-block;margin-top:.8rem;padding:.5em 1.1em;background:var(--accent);color:var(--accent-ink);border-radius:8px;text-decoration:none;font-weight:600}
a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}`;

const page = (lang, title, body) => `<!doctype html><html lang="${HTML_LANG[lang]}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>${STYLE}</style><main>${body}</main></html>`;

const STATE_CLASS = { running: 'ok', starting: 'warn', stopping: 'warn', building: 'warn' };
/** 服務狀態碼 → 語系文字；不認得的狀態顯示「未知」（不原樣輸出內部值）。 */
const KNOWN = new Set(['running', 'starting', 'stopping', 'building', 'stopped']);
const stateText = (d, s) => (KNOWN.has(s) ? d[s] : d.unknown);

/**
 * 沒有對應路由的說明頁：列出目前的服務路徑與狀態（可點擊）、管理介面連結與新增服務的做法。
 * 只列路徑、名稱與狀態，不含 port、環境變數或設定值；宣告了 host 的服務只在該主機名稱上列出。
 * @param {{path:string, host:string, table:{services:object[]}, states:Record<string,string>, lang:string, adminUrl:string, adminViaProxy?:boolean}} o adminViaProxy=false（server.adminViaProxy 關閉）時不放 /devhub/ 連結，只提示本機網址
 */
export function noRoutePage({ path, host, table, states = {}, lang, adminUrl, adminViaProxy = true }) {
  const d = DICT[lang] || DICT.en;
  const reqHost = String(host || '').replace(/:\d+$/, '').toLowerCase();
  const rows = table.services
    .filter((s) => s.path && (!s.host || s.host === reqHost))
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((s) => `<li><a href="${esc(s.path)}/">${esc(s.path)}</a><span class="st ${STATE_CLASS[states[s.key]] || ''}">${esc(s.key)}・${esc(stateText(d, states[s.key]))}</span></li>`);
  return page(lang, d.noRouteTitle, `<h1>${esc(d.noRouteTitle)}</h1>
<p>${fill(esc(d.noRouteLead), { path: `<code>${esc(String(path).slice(0, 120))}</code>` })}</p>
<h2>${esc(d.services)}</h2>${rows.length ? `<ul>${rows.join('')}</ul>` : `<p>${esc(d.empty)}</p>`}
<h2>${esc(d.add)}</h2><p>${esc(d.addHow)}</p>
${adminBlock(d, adminViaProxy, adminUrl, d.admin)}`);
}

/** 管理介面入口：允許經代理開啟時給按鈕加本機網址；關閉時（/devhub/ 會回 404）只提示本機網址。 */
const adminBlock = (d, viaProxy, adminUrl, label, withLocal = true) => viaProxy
  ? `<a class="b" href="/devhub/">${esc(label)}</a>${withLocal ? `\n<p>${fill(esc(d.adminLocal), { url: `<code>${esc(adminUrl)}</code>` })}</p>` : ''}`
  : `<p>${fill(esc(d.adminOff), { url: `<code>${esc(adminUrl)}</code>` })}</p>`;

/**
 * 後端連不上的錯誤說明頁。
 * @param {{key:string, port:number, status:number, code:string, state?:string|null}} i state 為狀態碼（starting、stopped、stopping、building…），沒有就顯示「無法取得」
 */
export function errorPage(i, lang, { adminUrl = '', adminViaProxy = true } = {}) {
  const d = DICT[lang] || DICT.en;
  const why = i.status === 504 ? d.errTimeout : d.errUnreachable;
  const state = i.state === 'starting' ? d.st_starting : i.state ? stateText(d, i.state) : d.st_unavailable;
  return page(lang, `${i.key}: ${why}`, `<h1>${esc(i.key)}${SEP[lang]}${esc(why)}</h1>
<p>${esc(d.state)}${SEP[lang]}<strong>${esc(state)}</strong>　${esc(d.backend)}${SEP[lang]}<code>127.0.0.1:${esc(i.port)}</code>${SEP[lang] === '：' ? `　（${esc(i.code)}）` : ` (${esc(i.code)})`}</p>
<p>${esc(d.errHint)}</p>
${adminBlock(d, adminViaProxy, adminUrl, d.errAction, false)}`);
}
