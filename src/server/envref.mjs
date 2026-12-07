// env 值引用其他服務在 devhub 代理上的對外網址：`${service:<key>.<屬性>}`（純邏輯，供驗證、啟動與顯示共用）。
// 只有這個寫法會展開；其他字面值（含 `$HOME`、`${X}`）原樣保留，既有設定行為不變。
import { hostOf } from './proxy.mjs';

/**
 * 可引用的屬性（都依被引用服務的 host／listen／path 與 proxy.host 算出）：
 * - origin：`https://<主機>[:port]`（沒有結尾斜線）
 * - url：origin 加服務的 path（path 為 `/` 時就是 `<origin>/`）
 * - host：`<主機>[:port]`（不含協定）
 * 要新增屬性：在這裡加名稱，並在 publicAddress 回傳同名欄位。
 */
export const REF_PROPS = ['origin', 'url', 'host'];
const REF_RE = /\$\{service:([^}]*)\}/g;
const BODY_RE = /^([A-Za-z][A-Za-z0-9_-]{0,39})\.([A-Za-z]+)$/;
const SYNTAX = `寫法：\${service:<服務 key>.<${REF_PROPS.join('|')}>}`;

/**
 * 找出值裡的全部引用；`${service:` 開頭但格式不對（少了 `}`、沒有屬性、屬性不認得）丟 Error。
 * @param {string} value
 * @returns {{key:string, prop:string}[]}
 */
export function parseRefs(value) {
  if (typeof value !== 'string' || !value.includes('${service:')) return [];
  const refs = [];
  const rest = value.replace(REF_RE, (_, body) => {
    const m = BODY_RE.exec(body);
    if (!m || !REF_PROPS.includes(m[2])) throw new Error(`服務引用格式錯誤：\${service:${body}}（${SYNTAX}）`);
    refs.push({ key: m[1], prop: m[2] });
    return '';
  });
  if (rest.includes('${service:')) throw new Error(`服務引用少了結尾的 }（${SYNTAX}）`);
  return refs;
}

/** 值是否含服務引用（格式錯誤的也算，讓呼叫端走驗證）。 */
export const hasRefs = (value) => typeof value === 'string' && value.includes('${service:');

/**
 * 服務在代理上的對外位址；服務沒有代理路由（path 與 port）或代理沒有 proxy.host 時丟 Error。
 * @param {string} key 被引用的服務 key（只用在錯誤訊息）
 * @param {{path?:string, port?:number, host?:string, listen?:number}|undefined} svc
 * @param {{host?:string|null, httpsPort?:number}} proxy host 為 proxy.host；httpsPort 為主 HTTPS listener 的 port（預設 443）
 * @returns {{origin:string, url:string, host:string}}
 */
export function publicAddress(key, svc, { host: proxyHost, httpsPort = 443 } = {}) {
  if (!svc) throw new Error(`引用的服務不存在：${key}`);
  if (!svc.path || !Number.isInteger(svc.port)) throw new Error(`引用的服務 ${key} 沒有代理路由（要有 path 與 port）`);
  const name = hostOf(svc.host, proxyHost || '') || String(proxyHost || '').toLowerCase();
  if (!proxyHost) throw new Error(`引用服務 ${key} 的對外網址需要先設定代理網域（proxy.host）`);
  const port = Number.isInteger(svc.listen) ? svc.listen : httpsPort;
  const host = port === 443 ? name : `${name}:${port}`;
  const origin = `https://${host}`;
  return { origin, url: origin + svc.path, host };
}

/**
 * 存檔時的驗證：每個 env 值的引用都要指到存在、且有代理路由的服務（可以引用自己）。不檢查 proxy.host：代理可以之後才啟用，啟動服務時再報。
 * @param {Record<string,string>} env
 * @param {Record<string,object>} services 存檔後的全部服務（含正在驗證的這一個）
 */
export function validateEnvRefs(env, services) {
  for (const [name, value] of Object.entries(env || {})) {
    let refs;
    try { refs = parseRefs(value); } catch (e) { throw new Error(`env.${name}：${e.message}`); }
    for (const r of refs) {
      const svc = Object.hasOwn(services, r.key) ? services[r.key] : undefined;
      if (!svc) throw new Error(`env.${name} 引用的服務不存在：${r.key}`);
      if (!svc.path || !Number.isInteger(svc.port)) throw new Error(`env.${name} 引用的服務 ${r.key} 沒有代理路由（要有 path 與 port 才有對外網址）`);
    }
  }
}

/** 哪些服務的 env 引用了 key（刪除服務、拿掉路由前檢查）。格式錯誤的值略過（手改設定檔的防呆）。 */
export function envReferrers(services, key) {
  return Object.keys(services).filter((k) => Object.values(services[k]?.env || {}).some((v) => { try { return parseRefs(v).some((r) => r.key === key); } catch { return false; } }));
}

/**
 * 展開 env 裡的引用；沒有引用的值原樣回傳。任何一個引用無法解析就丟 Error（訊息指出變數名稱）。
 * @param {Record<string,string>} env
 * @param {Record<string,object>} services
 * @param {{host?:string|null, httpsPort?:number}} proxy
 * @returns {{vars:Record<string,string>, expanded:string[]}} expanded：值含引用的變數名稱
 */
export function expandEnvRefs(env, services, proxy) {
  const vars = Object.create(null), expanded = [];
  for (const [name, value] of Object.entries(env || {})) {
    if (!hasRefs(value)) { vars[name] = value; continue; }
    try {
      parseRefs(value);
      vars[name] = value.replace(REF_RE, (_, body) => { const [key, prop] = body.split('.'); return publicAddress(key, Object.hasOwn(services, key) ? services[key] : undefined, proxy)[prop]; });
    } catch (e) { throw new Error(`env.${name}：${e.message}`); }
    expanded.push(name);
  }
  return { vars, expanded };
}
