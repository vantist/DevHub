// Orca plugin 的 worker：指令流程、狀態列、開啟介面的退路；以假的 Orca API 與 CLI 測試，不啟動任何程序。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlugin, pickLang, parseEnv, externalOpener } from '../orca/worker.mjs';

/** 假的 Orca 與外部相依；state.up 代表伺服器有沒有在執行。 */
function setup({ up = false, orcaOk = true, requireToken = false, ...deps } = {}) {
  const state = { up }, calls = [], host = [];
  const plugin = createPlugin(
    { host: { call: async (method, params) => { host.push([method, params]); } }, log: () => {} },
    {
      getEnv: async () => ({ DEVHUB_URL: 'http://127.0.0.1:4991', DEVHUB_CONFIG: '/nonexistent/services.json' }),
      find: () => '/usr/bin/node',
      orcaBin: () => '/usr/bin/orca',
      probeFn: async () => (state.up ? { kind: 'devhub', info: null } : { kind: 'none' }),
      cli: async (_node, _env, args) => {
        calls.push(args.join(' '));
        if (args[1] === 'start') state.up = true;
        if (args[1] === 'stop') state.up = false;
        return { ok: true, requireToken };
      },
      run: async ({ cmd, args }) => { calls.push([cmd, ...args].join(' ')); return { ok: cmd !== '/usr/bin/orca' || orcaOk }; },
      locale: 'zh-TW', platform: 'darwin', ...deps,
    },
  );
  const tones = () => host.filter(([m]) => m === 'statusBar.update').map(([, p]) => p.tone);
  return { plugin, calls, host, tones, state };
}

test('開啟：沒在執行先啟動，再用 orca tab create 開分頁', async () => {
  const s = setup();
  assert.equal(await s.plugin.commands['devhub.open'](), '已開啟 devhub');
  assert.deepEqual(s.calls, ['server start', 'server token', '/usr/bin/orca tab create --url http://127.0.0.1:4991/ --focus --json']);
  assert.deepEqual(s.tones(), ['accent', 'success']);
});

test('開啟：Orca 分頁開不起來就用外部瀏覽器；啟用 token 時網址不帶 token，只附說明', async () => {
  const s = setup({ up: true, orcaOk: false, requireToken: true });
  const msg = await s.plugin.commands['devhub.open']();
  assert.match(msg, /外部瀏覽器/);
  assert.match(msg, /devhub server token url/);
  assert.equal(s.calls.at(-1), 'open http://127.0.0.1:4991/');
  assert.ok(!s.calls.join(' ').includes('token='));
});

test('停止與狀態列', async () => {
  const s = setup({ up: true });
  await s.plugin.refresh();
  await s.plugin.commands['devhub.stop']();
  assert.deepEqual(s.tones(), ['success', 'accent', 'neutral']);
});

test('CLI 失敗或沒有 node：回傳原因，不丟例外', async () => {
  const fail = setup({ cli: async () => { throw new Error('port 被占用'); } });
  assert.equal(await fail.plugin.commands['devhub.start'](), 'devhub 失敗：port 被占用');
  const noNode = setup({ find: () => null });
  assert.match(await noNode.plugin.commands['devhub.start'](), /找不到 node/);
});

test('超過回覆時限先回應，完成後用通知；進行中不重複執行', async () => {
  let release;
  const s = setup({ replyMs: 5, cli: () => new Promise((r) => { release = r; }) });
  assert.match(await s.plugin.commands['devhub.start'](), /完成後會通知/);
  assert.match(await s.plugin.commands['devhub.stop'](), /還在進行/);
  release({ ok: true });
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(s.host.find(([m]) => m === 'notifications.show')?.[1], { title: 'devhub', body: 'devhub 已啟動' });
});

test('autoStart 關閉（預設）時啟用 plugin 不啟動伺服器', async () => {
  const s = setup();
  await s.plugin.boot();
  s.plugin.dispose();
  assert.deepEqual(s.calls, []);
});

test('語系、login shell 環境解析、外部瀏覽器指令', () => {
  assert.deepEqual(['zh-CN', 'ja-JP', 'ko', 'fr-FR', undefined].map(pickLang), ['zh-TW', 'ja', 'ko', 'en', 'en']);
  assert.deepEqual(parseEnv('rc 雜訊\n__M__A=1\0B=x=y\0', '__M__'), { A: '1', B: 'x=y' });
  assert.equal(parseEnv('沒有 marker', '__M__'), null);
  assert.equal(externalOpener('u', 'linux').cmd, 'xdg-open');
  assert.equal(externalOpener('u', 'win32').cmd, 'rundll32');
});
