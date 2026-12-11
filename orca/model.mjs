// /api/state → 側欄要畫的資料。純函式；判斷規則沿用網頁介面的模組，兩邊說法一致。
import { serviceFailed } from '../src/ui/aisuggest.mjs';
import { stackStatus } from '../src/ui/stackstate.mjs';
import { placeLabel, serviceUrl } from '../src/ui/svcinfo.mjs';

/** 控制字元換成空白：要打進終端機的文字裡，一個換行就等於按下 Enter。 */
export const oneLine = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim();

/** 一個服務在側欄的狀態：失敗類優先於程序狀態。 */
function stateOf(s, failed) {
  if (s.health === 'unhealthy') return 'unhealthy';
  if (s.status === 'occupied') return 'occupied';
  return failed ? 'failed' : s.status;
}

/** 一個服務要顯示的欄位；env 取自伺服器已遮蔽過的設定。 */
function serviceView(s, state) {
  const failed = serviceFailed(s, state.jobs);
  const dir = s.runningWorktree || s.selected;
  return {
    key: s.key,
    kind: s.kind,
    port: s.port ?? null,
    state: stateOf(s, failed),
    up: ['running', 'starting', 'partial', 'building'].includes(s.status),
    failed,
    error: failed ? s.healthError || s.engineError || '' : '',
    url: serviceUrl(s, state.proxy) || '',
    branch: s.kind === 'process' || !s.kind ? placeLabel(dir, state.worktrees) : '',
    claim: s.claim ? { reason: s.claim.reason ?? '', expiresAt: s.claim.expiresAt } : null,
    deps: [s.conf?.dependsOn ?? []].flat().map((d) => (typeof d === 'string' ? d : d?.service)).filter(Boolean),
    health: s.health ?? '',
    nextRestartAt: s.nextRestartAt ?? null,
    rebuild: !!s.conf?.build,
    env: Object.entries(s.conf?.env ?? {}).map(([k, v]) => `${k}=${v}`).join('\n'),
  };
}

/** Proxy 分頁：網域與憑證、監聽狀態、路由（有 proxy 路徑或自訂主機名稱的服務，含只轉送的路由）。 */
function proxyView(state, now = Date.now()) {
  const p = state.proxy ?? {};
  return {
    enabled: !!p.enabled,
    host: p.host ?? '',
    mode: p.mode ?? '',
    error: p.enabled ? oneLine(p.certError || p.https?.error || p.http?.error || '') : '',
    certs: (p.certs ?? []).map((c) => ({ host: c.host, daysLeft: c.expiresAt ? Math.floor((Date.parse(c.expiresAt) - now) / 86_400_000) : null, error: c.error ?? '' })),
    listeners: (p.listeners ?? []).map((l) => ({ port: String(l.port), listening: l.state === 'listening', error: l.error ?? '' })),
    routes: (state.services ?? []).filter((s) => s.path || s.conf?.host).map((s) => ({ key: s.key, from: `${s.conf?.host ?? ''}${s.path ?? ''}`, port: s.port ?? null, url: serviceUrl(s, p) || '', up: s.status === 'running' || s.status === 'occupied' })),
  };
}

/** 稽核紀錄 → 活動分頁的列；只取顯示需要的欄位（params 可能很長）。 */
export const auditView = (entries = []) => entries.map((e) => ({ at: Date.parse(e.ts), action: e.action, target: e.target ?? '', actor: e.actor ?? '', ok: e.result === 'ok' }));

/**
 * 系統分頁。
 * @param {{server:object, update:object|null, machine:object|null, repos:object|null, worktreeInit:object|null, ai:object|null}} r 各管理 API 的回應；讀不到的是 null
 */
export function systemView({ server, update, machine, repos, worktreeInit, ai }) {
  const configured = new Set((worktreeInit?.repos ?? []).filter((r) => r.configured).map((r) => r.repo));
  return {
    version: server.version,
    latest: update?.updateAvailable ? update.remote : '',
    autoStart: !!server.autoStart,
    restore: !!server.restoreOnBoot,
    ai: ai ? !!ai.enabled : null,
    machine: machine ? { engine: machine.engine ?? '', running: !!machine.running, containers: machine.containers?.length ?? 0, error: machine.error ?? '' } : null,
    repos: (repos?.repos ?? []).map((r) => ({ name: r.name, worktrees: r.worktrees ?? 0, init: configured.has(r.name) })).sort((a, b) => b.init - a.init || a.name.localeCompare(b.name)),
  };
}

/**
 * @param {object} state GET /api/state
 * @param {object|null} update GET /api/update
 */
export function overview(state, update = null) {
  const services = (state.services ?? []).filter((s) => s.configured && s.kind !== 'route').map((s) => serviceView(s, state));
  const byKey = Object.fromEntries((state.services ?? []).map((s) => [s.key, s]));
  const group = (name, keys) => {
    const members = keys.map((k) => byKey[k]).filter(Boolean);
    const { state: run, running, total } = stackStatus(members);
    return { name, run, running, total, members: services.filter((s) => keys.includes(s.key)).map((s) => ({ key: s.key, state: s.state })) };
  };
  const attention = services.filter((s) => s.failed).map((s) => ({ type: 'service', key: s.key, state: s.state, error: s.error }));
  const proxy = proxyView(state);
  if (proxy.error) attention.push({ type: 'proxy', error: proxy.error });
  if (update?.restartNeeded || update?.restartOnly) attention.push({ type: 'restart' });
  else if (update?.updateAvailable) attention.push({ type: 'update', version: update.remote });
  return {
    attention,
    services,
    proxy,
    stacks: Object.entries(state.stacks ?? {}).map(([name, s]) => group(name, s.members ?? [])),
    projects: (state.groups ?? []).filter((g) => !g.single).map((g) => group(g.project, g.keys)),
  };
}
