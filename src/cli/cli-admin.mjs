// CLI 的管理類指令：代理與憑證（proxy、tls）、Podman machine、設定匯出。只靠管理 API，不依賴 cli.mjs（避免循環引用）。
import fs from 'node:fs';
import path from 'node:path';
import { EXIT, CliError, usage, enc, intOpt, applySets, confirm } from './cliutil.mjs';

const getState = (ctx, refresh = false) => ctx.client.get(`/api/state${refresh ? '?refresh=1' : ''}`);

// ---------- proxy ----------
const LISTENER_STATE = { listening: '監聽中', 'in-use': 'port 被占用', error: '錯誤' };
/** 每個網域的憑證與每個 listener 各一行；舊版伺服器沒有 certs／listeners 時不顯示。 */
const proxyDetail = (p) => [
  ...(p.certs?.length ? ['憑證：', ...p.certs.map((c) => `  ${c.host}  ${c.error ? `✘ ${c.error}` : c.expiresAt ? `到期 ${c.expiresAt.slice(0, 10)}` : '尚未取得'}`)] : []),
  ...(p.listeners?.length ? ['監聽：', ...p.listeners.map((l) => `  ${l.port}  ${LISTENER_STATE[l.state] ?? l.state}${l.error ? `（${l.error}）` : ''}`)] : []),
].map((l) => `\n${l}`).join('');
export const proxyText = (p) => (p.enabled ? `Proxy ${p.phase}：https ${p.httpsPort} ${p.https.listening ? '監聽中' : p.https.error || '未監聽'}；http ${p.httpPort} ${p.http.listening ? '監聽中' : p.http.error || '未監聽'}${p.cert ? `；憑證剩 ${p.cert.daysLeft} 天` : ''}${p.certError ? `\n憑證錯誤：${p.certError}` : ''}${proxyDetail(p)}` : `Proxy 已停用${p.disabledReason ? `（${p.disabledReason}）` : ''}`);

/** proxy 的 Log：先取尾端，--follow 再接 SSE（initial=0 避免重複）。 */
async function proxyLogs(ctx) {
  const o = ctx.opts, q = new URLSearchParams({ tail: String(o.tail === undefined ? 50 : intOpt(o.tail, 'tail', 0)) });
  if (o.since) q.set('since', o.since);
  const { lines } = await ctx.client.get(`/api/proxy/logs/text?${q}`);
  if (!o.follow) return { ok: true, json: { ok: true, lines }, text: lines.join('\n') };
  if (lines.length) ctx.print(ctx.json ? JSON.stringify({ lines }) : lines.join('\n'));
  const ac = new AbortController();
  process.once('SIGINT', () => ac.abort());
  await ctx.client.follow('/api/proxy/logs?initial=0', (t) => (ctx.json ? ctx.print(JSON.stringify({ chunk: t })) : ctx.write(t)), ac.signal);
  return { ok: true, quiet: true };
}

export async function cmdProxy(ctx, [sub]) {
  if (sub === 'status') { const p = (await getState(ctx)).proxy; return { ok: true, json: { ok: true, proxy: p }, text: proxyText(p) }; }
  if (sub === 'rebind') { const p = await ctx.client.request('POST', '/api/proxy/rebind', {}); return { ok: true, json: { ok: true, proxy: p }, text: `✔ 已重新綁定\n${proxyText(p)}` }; }
  if (sub === 'renew') {
    await confirm(ctx, '續期會向 Let\'s Encrypt 申請新憑證，有次數限制（每週 5 張重複憑證）');
    const r = await ctx.client.request('POST', '/api/proxy/renew', {});
    return { ok: true, json: { ok: true, notAfter: r.notAfter }, text: `✔ 憑證已更新，到期 ${String(r.notAfter).slice(0, 10)}` };
  }
  if (sub === 'logs') return proxyLogs(ctx);
  throw usage('用法：devhub proxy status|rebind|renew --yes|logs');
}

// ---------- tls ----------
/** token 只從 stdin 或檔案讀：不接受命令列參數，也絕不輸出（錯誤訊息與稽核都不含內容）。沒要求寫入時回傳 null。 */
export async function readToken(ctx) {
  const o = ctx.opts;
  if (o['token-stdin'] && o['token-file']) throw usage('--token-stdin 與 --token-file 只能擇一');
  let raw = null;
  if (o['token-file']) { try { raw = fs.readFileSync(path.resolve(ctx.cwd, o['token-file']), 'utf8'); } catch (e) { throw usage(`讀不到 token 檔：${e.code || '錯誤'}`); } }
  else if (o['token-stdin']) { raw = ''; for await (const c of ctx.stdin) raw += c; }
  if (raw === null) return null;
  const t = raw.trim();
  if (!t) throw usage('token 是空的');
  return t;
}

const tlsText = (i) => [
  `host        ${i.settings.host || '（未設定）'}`, `domains     ${i.settings.domains?.length ? i.settings.domains.join(', ') : '（無）'}`, `mode        ${i.settings.mode}`, `dnsProvider ${i.settings.dnsProvider}`, `certDir     ${i.settings.certDir}`, `cfEnvFile   ${i.settings.cfEnvFile}`, `duckdnsEnvFile ${i.settings.duckdnsEnvFile}`, `duckdnsSetIp ${i.settings.duckdnsSetIp}`,
  ...Object.entries(i.tokens).map(([p, t]) => `token ${p}：${t.set ? '已設定' : '未設定'}${t.fromEnv ? '（環境變數優先）' : ''}`),
  ...(i.settings.mode === 'letsencrypt' && i.tokens[i.settings.dnsProvider] && !i.tokens[i.settings.dnsProvider].set && i.tokenGuide ? [`→ ${i.tokenGuide}`] : []),
  ...(Object.keys(i.envLocked).length ? [`被環境變數鎖定：${Object.entries(i.envLocked).map(([k, v]) => `${k}（${v}）`).join('、')}`] : []), `autoStart   ${i.autoStart ? 'on' : 'off'}`,
].join('\n');

export async function cmdTls(ctx, [sub]) {
  const o = ctx.opts;
  if (sub === 'show') { const i = await ctx.client.get('/api/tls'); return { ok: true, json: { ok: true, ...i }, text: tlsText(i) }; }
  if (!['test', 'apply'].includes(sub)) throw usage('用法：devhub tls show|test|apply');
  if (o['clear-token'] && (o['token-stdin'] || o['token-file'])) throw usage('--clear-token 不能與 --token-stdin／--token-file 同時使用');
  if (sub === 'test' && o['clear-token']) throw usage('--clear-token 只用於 tls apply');
  if (sub !== 'test' && o['set-ip']) throw usage('--set-ip 只用於 tls test');
  if (sub === 'test' && o['set-ip']) await confirm(ctx, '--set-ip 會把 DuckDNS 子網域的 A 紀錄改成 127.0.0.1（對外的 DNS 變更）');
  if (sub === 'apply') await confirm(ctx, '套用 TLS 設定會改寫 devhub 設定檔，並可能寫入或清除 DNS token、重新申請憑證');
  const info = await ctx.client.get('/api/tls');
  const settings = applySets(info.settings, o.set), p = settings.dnsProvider, token = await readToken(ctx);
  if (sub === 'test') {
    const { checks } = await ctx.client.request('POST', '/api/tls/test', { settings, token, setIp: !!o['set-ip'] });
    const ok = checks.every((c) => c.ok !== false);
    return { ok, json: { ok, checks }, text: checks.map((c) => `${c.ok === false ? '✘' : '✔'} ${c.name}：${c.detail}`).join('\n') };
  }
  try {
    const r = await ctx.client.request('POST', '/api/tls/apply', { settings, tokens: token ? { [p]: token } : {}, clearTokens: o['clear-token'] ? [p] : [], token, confirmReissue: !!o.reissue });
    return { ok: true, json: { ok: true, reissued: r.reissued, newUrl: r.newUrl }, text: `✔ 已套用${r.reissued ? '，憑證已重新申請並熱更新' : ''}${r.newUrl ? `；主機名稱已變更，請改開 ${r.newUrl}` : ''}` };
  } catch (e) {
    if (e.extra?.data?.needsConfirm) throw new CliError(`${e.message}。確定要申請憑證（含新增的其他網域）請加 --reissue`, EXIT.CONFIRM);
    throw e;
  }
}

// ---------- ca ----------
/** 本機根 CA：path 只印路徑（給腳本用）；trust 印各平台的信任安裝指令。不自動執行、不提權；私鑰不經過 API。 */
export async function cmdCa(ctx, [sub]) {
  if (!['path', 'trust'].includes(sub)) throw usage('用法：devhub ca path|trust');
  const ca = await ctx.client.get('/api/ca');
  if (!ca.exists) throw new CliError(`尚未建立本機根 CA（目前 tls.mode：${ca.mode}）。先執行 devhub tls apply --yes --set mode=local-ca 啟用本機 CA，啟動時會自動產生${ca.error ? `；${ca.error}` : ''}`);
  if (sub === 'path') return { ok: true, json: { ok: true, file: ca.file }, text: ca.file };
  const g = ca.guide;
  const text = [
    `根 CA：${ca.file}`, `SHA-256：${ca.fingerprint}`, `到期：${ca.notAfter.slice(0, 10)}`, '以下指令請自行執行（devhub 不會自動提權或改動系統信任）：',
    ...g.guides.flatMap((x, i) => ['', `${x.platform}${i === 0 ? '（目前平台）' : ''}`, ...x.steps.flatMap((st) => [`  # ${st.label}`, `  ${st.cmd}`])]),
    '', 'Node.js 程式（不讀系統信任）：', `  ${g.node}`,
  ].join('\n');
  return { ok: true, json: { ok: true, file: ca.file, fingerprint: ca.fingerprint, guide: g }, text };
}

// ---------- machine ----------
export async function cmdMachine(ctx, [sub]) {
  const m = (await getState(ctx)).machine;
  const need = () => { if (!m) throw new CliError('沒有容器服務，不需要 podman machine'); if (!m.managed) throw new CliError(`${m.engine || '容器引擎'} 沒有 machine 概念（Linux 或 docker），不需啟停`); };
  if (sub === 'status') {
    if (!m) return { ok: true, json: { ok: true, machine: null }, text: '沒有容器服務（不呼叫引擎）' };
    return { ok: true, json: { ok: true, machine: m }, text: `${m.engine} machine ${m.name ?? '-'}：${m.running ? '執行中' : '未執行'}${m.managed ? '' : '（無 machine 概念）'}${m.busy ? `（${m.busy}）` : ''}${m.error ? `；錯誤：${m.error}` : ''}${m.containers.length ? `\n執行中的容器：${m.containers.join('、')}` : ''}` };
  }
  if (sub === 'start') { need(); await ctx.client.request('POST', '/api/machine/start', {}); return { ok: true, json: { ok: true }, text: '✔ podman machine 已啟動' }; }
  if (sub === 'stop') {
    need();
    await confirm(ctx, `停止 podman machine 會停掉 machine 內所有容器（${m.containers.length ? m.containers.join('、') : '目前沒有執行中的容器'}）`);
    await ctx.client.request('POST', '/api/machine/stop', { confirm: true });
    return { ok: true, json: { ok: true, stoppedContainers: m.containers }, text: `✔ podman machine 已停止${m.containers.length ? `；受影響的容器：${m.containers.join('、')}` : ''}` };
  }
  throw usage('用法：devhub machine status|start|stop --yes');
}

// ---------- config ----------
export async function cmdConfig(ctx, [sub]) {
  if (sub === 'path') { const f = (await getState(ctx)).config.file; return { ok: true, json: { ok: true, file: f }, text: f }; }
  if (sub === 'export') { const r = await ctx.client.get('/api/config'); return { ok: true, json: { ok: true, ...r }, text: JSON.stringify(r.config, null, 2) }; }
  throw usage('用法：devhub config path|export');
}
