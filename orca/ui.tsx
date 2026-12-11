// panel 各分頁共用：呼叫 worker、顯示結果、「丟給 agent」的按鈕。
import { atom, set, env, plugin, Button } from 'orca';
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
