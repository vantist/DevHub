// 目錄結構無關：核心清單、執行期複本、介面資產、程序辨識、根目錄偵測在「檔案都在根目錄」與「搬進 src/」兩種結構下都要運作。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { coreFiles, coreHash } from '../src/shared/release.mjs';
import { runtimeEntries } from '../src/shared/runtime.mjs';
import { createAssets, hashAssets, ASSET_FILES } from '../src/server/assets.mjs';
import { runsDevhubFrom } from '../src/shared/serverctl.mjs';
import { findRoot, ROOT } from '../src/shared/paths.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-layout-'));
let n = 0;
const dir = () => { const d = path.join(tmp, `t${n++}`); fs.mkdirSync(d, { recursive: true }); return d; };
const write = (root, rel, text = rel) => { const f = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };

test('coreFiles：子目錄與 ../ 的 import 以 importer 所在目錄解析；跑出根目錄的略過；同內容不同位置雜湊不同', () => {
  const root = dir();
  write(root, 'devhub.mjs', "import './src/server/main.mjs';");
  write(root, 'src/server/main.mjs', "import { a } from '../shared/a.mjs'; import './b.mjs'; const x = await import('../../escape.mjs'); import '../../../outside.mjs';");
  write(root, 'src/shared/a.mjs', "export { c } from './sub/c.mjs'; import '../server/b.mjs';");
  write(root, 'src/shared/sub/c.mjs', 'export const c = 1;'); write(root, 'src/server/b.mjs', ''); write(root, 'src/cli/cli.mjs', ''); write(root, 'escape.mjs', '');
  assert.deepEqual(coreFiles(root), ['devhub.mjs', 'escape.mjs', 'src/server/b.mjs', 'src/server/main.mjs', 'src/shared/a.mjs', 'src/shared/sub/c.mjs']);
  const h = coreHash(root); write(root, 'src/cli/cli.mjs', 'changed'); assert.equal(coreHash(root), h, '非核心不影響雜湊');
  write(root, 'src/shared/sub/c.mjs', 'changed'); assert.notEqual(coreHash(root), h);
});

test('runtimeEntries：根目錄 .mjs（shim）、src/、config/、package*.json 才收，其他一律不收', () => {
  const root = dir();
  for (const f of ['devhub.mjs', 'src/server/main.mjs', 'src/ui/index.html', 'src/ui/assets/icon.svg', 'src/ui/i18n/en.mjs', 'config/services.example.json', 'package.json', 'package-lock.json', 'test/a.test.mjs', 'docs/x.md', 'bin/devhub.mjs', 'site/index.html', 'packages/installer/package.json']) write(root, f);
  assert.deepEqual(runtimeEntries(root), ['config/services.example.json', 'devhub.mjs', 'package-lock.json', 'package.json', 'src/server/main.mjs', 'src/ui/assets/icon.svg', 'src/ui/i18n/en.mjs', 'src/ui/index.html']);
});

test('介面資產：版本目錄的 src/ui/ 找得到、讀得到；缺 src/ui/index.html 的目錄不是候選', () => {
  const parent = dir(), run = dir();
  const mk = (d, version) => { write(d, 'package.json', JSON.stringify({ name: 'devhub', version, devhub: { coreVersion: 1, coreHash: 'x' } })); for (const f of ASSET_FILES) write(d, f, `${f}:${version}`); };
  mk(run, '1.0.0'); mk(path.join(parent, '1.0.0'), '1.0.0');
  let t = 0;
  const a = createAssets({ runtimeRoot: run, sourceRoot: path.join(parent, '1.0.0'), version: '1.0.0', coreVersion: 1, now: () => t });
  mk(path.join(parent, '1.1.0'), '1.1.0'); t += 3000;
  assert.equal(a.current().version, '1.1.0');
  for (const f of ASSET_FILES) assert.equal(a.read(f).toString(), `${f}:1.1.0`, f);
  write(path.join(parent, '1.2.0'), 'package.json', JSON.stringify({ name: 'devhub', version: '1.2.0', devhub: { coreVersion: 1 } })); t += 3000;
  assert.equal(a.current().version, '1.1.0', '沒有 src/ui/index.html 的舊結構目錄不是候選');
  assert.match(hashAssets(path.join(parent, '1.1.0')), /^[0-9a-f]{8}$/);
  assert.ok(ASSET_FILES.every((f) => f.startsWith('src/ui/')), ASSET_FILES.join());
});

test('runsDevhubFrom：根目錄 devhub.mjs 與 src/server/main.mjs 都算', () => {
  const d = dir();
  assert.equal(runsDevhubFrom(`node ${path.join(d, 'devhub.mjs')}`, [d]), true);
  assert.equal(runsDevhubFrom(`node ${path.join(d, 'src', 'server', 'main.mjs')}`, [d]), true);
  assert.equal(runsDevhubFrom(`node ${path.join(d, 'other.mjs')}`, [d]), false);
  assert.equal(runsDevhubFrom('node x', [null]), false);
});

test('findRoot：往上找 name 為 devhub 的 package.json，與檔案深度無關；找不到回傳起點', () => {
  const root = dir(); write(root, 'package.json', JSON.stringify({ name: 'devhub' })); write(root, 'src/shared/a.mjs', '');
  assert.equal(findRoot(path.join(root, 'src', 'shared')), root);
  assert.equal(findRoot(root), root);
  const inner = path.join(root, 'node_modules', 'x'); write(inner, 'package.json', JSON.stringify({ name: 'x' }));
  assert.equal(findRoot(inner), root, '其他套件的 package.json 不算');
  const none = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-noroot-'));
  assert.equal(findRoot(none), none);
  assert.equal(ROOT, path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
});
