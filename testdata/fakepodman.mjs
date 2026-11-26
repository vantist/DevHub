#!/usr/bin/env node
// 假 podman：給測試放在 PATH 上取代真的引擎，狀態存在 FAKE_PODMAN_STATE（JSON）。只實作 devhub 會呼叫的子命令，並把每次呼叫記到 calls。
import fs from 'node:fs';
const file = process.env.FAKE_PODMAN_STATE;
// 背景輪詢會讓多個 podman 同時執行：以目錄鎖序列化「讀—改—寫」，避免互相覆蓋狀態
const lock = `${file}.lock`;
for (let i = 0; ; i++) {
  try { fs.mkdirSync(lock); break; } catch (e) { if (e.code !== 'EEXIST' || i > 2000) throw e; if (i > 500) { try { fs.rmdirSync(lock); } catch { /* 殘留的鎖 */ } } Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5); }
}
process.on('exit', () => { try { fs.rmdirSync(lock); } catch { /* 已釋放 */ } });
const st = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { machine: true, containers: {}, calls: [] };
const args = process.argv.slice(2);
st.calls.push(args);
const save = () => fs.writeFileSync(file, JSON.stringify(st));
const fail = (msg, code = 125) => { save(); process.stderr.write(`Error: ${msg}\n`); process.exit(code); };
const out = (v) => { save(); process.stdout.write(typeof v === 'string' ? v : JSON.stringify(v)); process.exit(0); };
const [cmd, ...rest] = args;
const names = (a) => a.filter((x) => !x.startsWith('-') && !/^\d+$/.test(x));

if (cmd === 'machine') {
  if (rest[0] === 'list') out([{ Name: 'fake-machine', Running: st.machine, Starting: false }]);
  if (rest[0] === 'start') { if (st.failMachineStart) fail('machine start 失敗：vm 起不來', 125); st.machine = true; out(''); }
  if (rest[0] === 'stop') { st.machine = false; out(''); }
}
if (!st.machine) fail('Cannot connect to Podman', 125);
if (cmd === 'info') out('{}');
if (cmd === 'ps') out(Object.entries(st.containers).map(([n, c]) => ({ Names: [n], Image: c.image || 'img', State: c.state, Status: c.state === 'running' ? 'Up 1 second' : 'Exited (0) 1 second ago', StartedAt: c.state === 'running' ? Math.floor(c.startedAt / 1000) : 0, Labels: c.labels || null, Ports: [] })));
if (cmd === 'inspect') {
  const c = st.containers[rest[0]];
  if (!c) fail(`inspecting object: no such object: "${rest[0]}"`);
  out([{ State: { Running: c.state === 'running', StartedAt: new Date(c.startedAt || 0).toISOString() }, Config: {} }]);
}
if (cmd === 'run') { const n = rest[rest.indexOf('--name') + 1]; st.containers[n] = { state: 'running', startedAt: Date.now(), image: rest.at(-1) }; out('abc123\n'); }
if (cmd === 'start') { for (const n of names(rest)) { if (!st.containers[n]) fail(`no such container ${n}`); st.containers[n].state = 'running'; st.containers[n].startedAt = Date.now(); } out(''); }
if (cmd === 'stop' || cmd === 'kill') { for (const n of names(rest)) if (st.containers[n]) st.containers[n].state = 'exited'; out(''); }
if (cmd === 'exec') out('');
if (cmd === 'logs') { const n = rest.at(-1); if (!st.containers[n]) fail(`no such container ${n}`); out('line one\nline two\nline three\n'); }
fail(`fakepodman：不支援 ${args.join(' ')}`, 2);
