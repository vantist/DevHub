import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { plat } from '../../platform.mjs';
import { winLaunchEnv } from '../../serverctl.mjs';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wmi-'));
const script = path.join(dir, 's.mjs'); fs.writeFileSync(script, "console.error('HELLO ' + process.pid); process.exit(1);\n");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const N = Number(process.argv[2] || 20); let bad = 0;
for (let i = 0; i < N; i++) {
  const log = path.join(dir, `log${i}.txt`); fs.writeFileSync(log, '--- head ---\n');
  const fd = fs.openSync(log, 'a'); const t0 = Date.now();
  const env = winLaunchEnv({ ...process.env, DEVHUB_URL: 'http://127.0.0.1:1' });
  let pid, err = '';
  try { ({ pid } = await plat.launchBreakaway({ node: process.execPath, args: [script], cwd: dir, env, logFile: log })); } catch (e) { err = e.message; }
  fs.closeSync(fd);
  const t1 = Date.now(); const samples = [];
  for (let k = 0; k < 12; k++) { samples.push(plat.pidAlive(pid) ? 'A' : '-'); const txt = fs.readFileSync(log, 'utf8'); if (/HELLO/.test(txt) && k >= 2) break; await sleep(500); }
  const txt = fs.readFileSync(log, 'utf8');
  const ok = /HELLO/.test(txt); if (!ok) bad++;
  console.log(`#${i} ${ok ? 'ok ' : 'BAD'} launch=${t1 - t0}ms pid=${pid} alive=${samples.join('')} err=${err} log=${JSON.stringify(txt.slice(0, 120))}`);
  if (!ok) { try { console.log(plat.run ? '' : ''); } catch {} }
}
console.log(`bad ${bad}/${N}`);
