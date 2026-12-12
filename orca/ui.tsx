// panel 各分頁共用：呼叫 worker、顯示結果、「丟給 agent」的按鈕。
import { atom, set, read, env, plugin, Button } from 'orca';
import { strings, fill } from './i18n.mjs';

export const notice = atom<{ ok: boolean; message: string } | null>(null);

export async function send(name: string, input: object) {
  const t = strings(env.locale);
  try { set(notice, (await plugin.request(name, input as any, { timeoutMs: 60_000 })) as any); } catch (e: any) { set(notice, { ok: false, message: fill(t.askFailed, { err: e.message }) }); }
}

/** 把指令填進 agent 輸入框（不送出）。 */
export const ask = (action: string, name = '') => send('ask', { action, name, locale: env.locale });

export function Ask({ t, action, name, label }: any) {
  return <Button size="xs" variant="outline" onPress={() => ask(action, name)}>{t[label]}</Button>;
}

/** 背景工作（worker 白名單內的動作）的最新清單；panel 輪詢更新。 */
export const jobs = atom<any[]>([]);

export async function loadJobs() {
  try { set(jobs, ((await plugin.request('jobs')) as any).jobs); } catch { /* 下一輪再讀 */ }
}

/** 直接執行（不經 agent）：worker 在背景跑，進度與結果顯示在側欄最上面。 */
export async function run(action: string, name = '') {
  const t = strings(env.locale);
  try {
    const r: any = await plugin.request('exec', { action, name });
    if (!r.ok) set(notice, { ok: false, message: fill(t.runFailed, { err: t[r.reason === 'busy' ? 'runBusy' : 'runUnknown'] }) });
  } catch (e: any) { set(notice, { ok: false, message: fill(t.runFailed, { err: e.message }) }); }
  await loadJobs();
}

/** 同一個目標在跑時按鈕停用，避免重複按。 */
export function Run({ t, action, name = '', label }: any) {
  const busy = read(jobs).some((j) => j.state === 'running' && j.name === name && (name || j.action === action));
  return <Button size="xs" variant="outline" disabled={busy} onPress={() => run(action, name)}>{t[label]}</Button>;
}
