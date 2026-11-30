// DNS 供應商 token 的輸入位置說明：token 只由使用者本人在管理介面輸入，agent 不索取、不經手。
// 伺服器、CLI、MCP 的錯誤與狀態訊息共用這段文字，讓 agent 直接轉告使用者（零依賴）。

const LABEL = { cloudflare: 'Cloudflare', duckdns: 'DuckDNS' };

/**
 * 產生「token 要在哪裡輸入」的說明。
 * @param {{provider?:string, host?:string, env?:object}} [o] host 已知時列出代理網域入口；port 取自 DEVHUB_PORT（預設 4999）。
 * @returns {string}
 */
export function tokenGuide({ provider, host, env = process.env } = {}) {
  const port = env.DEVHUB_PORT || 4999;
  const urls = `${host ? `https://${host}/devhub/ 或 ` : ''}http://127.0.0.1:${port}`;
  const field = LABEL[provider] ? `${LABEL[provider]} token 欄位` : '該供應商的 token 欄位';
  return `token 只能由使用者本人在管理介面輸入：開啟 ${urls}，右上角「設定」→ 憑證選「Let's Encrypt」→ DNS 供應商 → ${field}，填入後按「套用」。agent 不索取、不經手 token，也請勿把 token 貼進對話。`;
}
