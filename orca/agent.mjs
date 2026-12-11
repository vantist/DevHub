// 把指令填進目前 workspace 的 agent 輸入框。只打字、不按 Enter：要不要執行永遠由使用者決定。
import { fill, strings } from './i18n.mjs';
import { oneLine } from './model.mjs';

/** 等新開的 agent 出現輸入框的上限。 */
export const READY_TIMEOUT_MS = 20_000;

/**
 * @param {{call:(method:string, params?:object)=>Promise<any>, waitReady:(terminalId:string)=>Promise<boolean>}} deps
 *   waitReady：agent 停在輸入框才回傳 true（停在確認對話框時打字會被當成選擇）。
 */
export function createAsker({ call, waitReady }) {
  /** 開過但還沒就緒的 agent（workspaceId → terminalId）：下次直接用它，不再多開。 */
  const pending = new Map();

  /** @returns {Promise<{ok:boolean, message:string}>} */
  return async function ask({ action, name = '', locale }) {
    const text = strings(locale);
    if (!Object.hasOwn(text.p, action)) throw new Error(`unknown action: ${action}`);
    const prompt = oneLine(fill(text.p[action], { n: oneLine(name) }));
    const say = (ok, key, params) => ({ ok, message: fill(text[key], params) });

    const ws = await call('workspace.readContext');
    if (!ws?.workspaceId) return say(false, 'noWorkspace');
    const open = new Set(ws.terminals.map((t) => t.id));
    const { agents } = await call('agents.list', { workspaceId: ws.workspaceId });
    const inTerminal = agents.filter((a) => a.terminalId && open.has(a.terminalId));
    // 閒著的優先，其次工作中的（打的字會留在輸入框）；blocked／waiting 停在問題上，打字等於回答它
    const target = ['done', 'working'].flatMap((state) => inTerminal.filter((a) => a.state === state).sort((a, b) => b.stateStartedAt - a.stateStartedAt))[0];
    const type = (terminalId) => call('terminal.sendText', { terminalId, text: prompt, enter: false });

    if (target) {
      await type(target.terminalId);
      return say(true, 'filled', { title: oneLine(target.title || target.agent || 'agent') });
    }
    if (inTerminal.length) return say(false, 'agentWaiting');

    let terminalId = pending.get(ws.workspaceId);
    if (!open.has(terminalId)) {
      ({ terminalId } = await call('agent.launch', { workspaceId: ws.workspaceId, agent: agents.find((a) => a.agent)?.agent ?? 'claude' }));
      pending.set(ws.workspaceId, terminalId);
    }
    if (!(await waitReady(terminalId))) return say(false, 'agentNotReady');
    pending.delete(ws.workspaceId);
    await type(terminalId);
    return say(true, 'launched');
  };
}
