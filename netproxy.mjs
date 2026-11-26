// 對外連線（ACME、Cloudflare、DuckDNS）走公司 proxy：讀 HTTPS_PROXY／HTTP_PROXY／NO_PROXY（大小寫皆可）。
// 用 Node 內建的 http.setGlobalProxyFromEnv（Node 24.5+ 或 22.21+），同時涵蓋 fetch 與 http(s).request，不需額外套件。
import nodeHttp from 'node:http';

const pick = (env, name) => env[name] || env[name.toLowerCase()] || '';

/**
 * 有設定 proxy 環境變數時啟用全域 proxy；本機位址一律直連。
 * @returns {{enabled:boolean, reason?:string}} enabled=false 且有 reason 代表設了 proxy 但 Node 太舊
 */
export function enableEnvProxy({ env = process.env, http = nodeHttp } = {}) {
  const httpsProxy = pick(env, 'HTTPS_PROXY'), httpProxy = pick(env, 'HTTP_PROXY');
  if (!httpsProxy && !httpProxy) return { enabled: false };
  if (typeof http.setGlobalProxyFromEnv !== 'function') return { enabled: false, reason: `Node ${process.versions.node} 不支援 HTTPS_PROXY／HTTP_PROXY，需 Node 24.5 以上（或 22.21 以上）` };
  const noProxy = ['localhost', '127.0.0.1', '::1', pick(env, 'NO_PROXY')].filter(Boolean).join(',');
  http.setGlobalProxyFromEnv({ HTTPS_PROXY: httpsProxy, HTTP_PROXY: httpProxy, NO_PROXY: noProxy });
  return { enabled: true };
}
