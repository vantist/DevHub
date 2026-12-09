/**
 * 「別人改了什麼」的純邏輯（不碰 DOM，瀏覽器與測試共用）：從 /api/state 的 changes 找出新事件、決定要重抓哪些畫面、要通知哪幾筆。
 */

/** 啟停類操作由 agent（CLI／MCP）發起時，既有的服務與 job 提示已經通知過，不再重複。 */
const LIFECYCLE = /^((group|stack)\.)?(start|restart|stop)$|^(takeover|forcestop|rebuild)$/;
/** 代理與憑證設定面板顯示的內容。 */
const PANEL_TLS = /^(tls|proxy|server|ai)\.|^config\.update$/;

/**
 * @param {{boot:string, seq:number}|null} seen 已處理到哪裡；null＝頁面剛載入（既有事件不算新的）
 * @param {{boot:string, list:{seq:number}[]}|undefined} changes 舊版伺服器沒有這個欄位
 */
export function takeChanges(seen, changes) {
  if (!changes) return { seen, fresh: [] };
  const { boot, list } = changes, seq = list.at(-1)?.seq ?? 0;
  const from = !seen ? seq : seen.boot === boot ? seen.seq : 0; // 伺服器重啟過：序號從頭算，清單裡的都是新的
  return { seen: { boot, seq: Math.max(seq, from) }, fresh: list.filter((e) => e.seq > from) };
}

/**
 * 本分頁自己做的事不用再處理（操作後本來就會重抓）。其他分頁的介面操作只重抓、不通知。
 * @returns {{others:object[], notify:object[], panels:{service:Set<string>, stack:Set<string>, tls:boolean, repos:boolean, worktreeInit:boolean, ai:boolean, plugins:boolean}}}
 */
export function planChanges(fresh, client) {
  const others = fresh.filter((e) => !client || e.client !== client);
  const targets = (re) => new Set(others.filter((e) => re.test(e.action) && e.target).map((e) => e.target));
  const any = (re) => others.some((e) => re.test(e.action));
  return {
    others,
    notify: others.filter((e) => e.source !== 'ui' && !((e.source === 'cli' || e.source === 'mcp') && LIFECYCLE.test(e.action))),
    panels: {
      service: targets(/^service\./), stack: targets(/^stack\.(create|update|delete)$/),
      tls: any(PANEL_TLS), repos: any(/^repo\.|^config\.update$/), worktreeInit: any(/^(worktreeinit|service|repo)\.|^config\.update$/),
      ai: any(/^ai\.|^config\.update$/), plugins: any(/^plugin\./),
    },
  };
}
