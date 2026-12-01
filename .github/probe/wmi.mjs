import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process';
import { plat } from '../../platform.mjs';
import { winLaunchEnv } from '../../serverctl.mjs';
const HOLD = process.argv[2] === 'hold', N = Number(process.argv[3] || 40), W = 4;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wmi-'));
const script = path.join(dir, 's.mjs'); fs.writeFileSync(script, "console.error('HELLO ' + process.pid); process.exit(1);\n");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const burners = Array.from({ length: 6 }, () => spawn(process.execPath, ['-e', 'for(;;){}'], { stdio: 'ignore' }));
let bad = 0, done = 0, idx = 0; const out = [];
async function worker() {
  for (;;) {
    const i = idx++; if (i >= N) return;
    const log = path.join(dir, `log${i}.txt`); fs.writeFileSync(log, '--- head ---\n');
    let fd = HOLD ? fs.openSync(log, 'a') : null; if (!HOLD) fs.appendFileSync(log, '');
    const env = winLaunchEnv({ ...process.env, DEVHUB_URL: 'http://127.0.0.1:1' });
    let pid, err = '';
    try { ({ pid } = await plat.launchBreakaway({ node: process.execPath, args: [script], cwd: dir, env, logFile: log })); } catch (e) { err = e.message; }
    if (fd !== null) fs.closeSync(fd);
    let ok = false;
    for (let k = 0; k < 40 && !ok; k++) { ok = /HELLO/.test(fs.readFileSync(log, 'utf8')); if (!ok) await sleep(250); }
    if (!ok) bad++; done++;
    out.push(`#${i} ${ok ? 'ok' : 'BAD'} pid=${pid} alive=${plat.pidAlive(pid)} err=${err} log=${JSON.stringify(fs.readFileSync(log, 'utf8').slice(0, 80))}`);
  }
}
await Promise.all(Array.from({ length: W }, worker));
burners.forEach((b) => b.kill());
console.log(out.filter((l) => l.includes('BAD')).join('\n')); console.log(`${HOLD ? 'hold' : 'nohold'} bad ${bad}/${N}`);
process.exit(0);
