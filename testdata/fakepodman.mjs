#!/usr/bin/env node
// 假 podman：給測試放在 PATH 上取代真的引擎，狀態存在 FAKE_PODMAN_STATE（JSON）。只實作 devhub 會呼叫的子命令，並把每次呼叫記到 calls。
import fs from 'node:fs';
const file = process.env.FAKE_PODMAN_STATE;
// 背景輪詢會讓多個 podman 同時執行：以目錄鎖序列化「讀—改—寫」，避免互相覆蓋狀態
const lock = `${file}.lock`;
for (let i = 0; ; i++) {
  try { fs.mkdirSync(lock); break; } catch (e) { if (e.code !== 'EEXIST' || i > 2000) throw e; if (i > 500) { try { fs.rmdirSync(lock); } catch { /* 殘留的鎖 */ } } Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5); }
}
let released = false;
const release = () => { if (!released) { released = true; try { fs.rmdirSync(lock); } catch { /* 已釋放 */ } } };
process.on('exit', release);
const st = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { machine: true, containers: {}, calls: [] };
const args = process.argv.slice(2);
st.calls.push(args);
// 先寫暫存檔再換名：測試程序會同時讀這個檔，直接寫入會讓它讀到寫到一半的空內容
const save = () => { const tmp = `${file}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify(st)); fs.renameSync(tmp, file); };
const fail = (msg, code = 125) => { save(); process.stderr.write(`Error: ${msg}\n`); process.exit(code); };
const out = (v) => { save(); process.stdout.write(typeof v === 'string' ? v : JSON.stringify(v)); process.exit(0); };
const [cmd, ...rest] = args;
const labelsOf = (a) => Object.fromEntries(a.flatMap((x, i) => (a[i - 1] === '--label' ? [[x.slice(0, x.indexOf('=')), x.slice(x.indexOf('=') + 1)]] : [])));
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
  out([{ State: { Running: c.state === 'running', StartedAt: new Date(c.startedAt || 0).toISOString() }, Config: { Labels: c.labels || {} } }]);
}
if (cmd === 'run') { const n = rest[rest.indexOf('--name') + 1]; if (st.containers[n]) fail(`name "${n}" is already in use`); st.containers[n] = { state: 'running', startedAt: Date.now(), image: rest.at(-1), labels: labelsOf(rest) }; out('abc123\n'); }
if (cmd === 'rm') { const n = rest.at(-1); if (rest.some((x) => x === '-f' || x === '-v' || x === '--force')) fail('fakepodman：devhub 不該用 -f／-v 移除容器'); if (!st.containers[n]) fail(`no such container ${n}`); if (st.containers[n].state === 'running') fail(`cannot remove running container ${n}`); delete st.containers[n]; out(n); }
if (cmd === 'image' && rest[0] === 'inspect') { const im = (st.images || {})[rest[1]]; if (!im) fail(`${rest[1]}: image not known`); out([{ Id: im.id, Labels: im.labels, Config: { Labels: im.labels } }]); }
if (cmd === 'build') { // 模擬建置：st.buildFail＝失敗、st.buildHang＝卡住（放掉鎖，等被終止）；每個映像 id 隨建置次數遞增
  const tag = rest[rest.indexOf('-t') + 1];
  process.stdout.write(`STEP 1: FROM busybox\nSTEP 2: building ${tag}\n`);
  if (st.buildHang) { save(); release(); setInterval(() => {}, 1000); await new Promise(() => {}); /* 卡住直到被終止 */ } else {
    if (st.buildFail) { process.stderr.write('STEP 3: RUN false\nError: building at STEP "RUN false": exit status 1\n'); fail('build failed', 1); }
    st.buildCount = (st.buildCount || 0) + 1;
    (st.images ??= {})[tag] = { id: `sha256:img${st.buildCount}`, labels: labelsOf(rest) };
    out('');
  }
} else
if (cmd === 'start') { for (const n of names(rest)) { if (!st.containers[n]) fail(`no such container ${n}`); st.containers[n].state = 'running'; st.containers[n].startedAt = Date.now(); } out(''); }
if (cmd === 'stop' || cmd === 'kill') { for (const n of names(rest)) if (st.containers[n]) st.containers[n].state = 'exited'; out(''); }
if (cmd === 'exec') out('');
if (cmd === 'logs') { const n = rest.at(-1); if (!st.containers[n]) fail(`no such container ${n}`); out('line one\nline two\nline three\n'); }
fail(`fakepodman：不支援 ${args.join(' ')}`, 2);
