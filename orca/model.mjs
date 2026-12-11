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
  if (update?.restartNeeded || update?.restartOnly) attention.push({ type: 'restart' });
  else if (update?.updateAvailable) attention.push({ type: 'update', version: update.remote });
  return {
    attention,
    services,
    stacks: Object.entries(state.stacks ?? {}).map(([name, s]) => group(name, s.members ?? [])),
    projects: (state.groups ?? []).filter((g) => !g.single).map((g) => group(g.project, g.keys)),
  };
}
