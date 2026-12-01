// 目錄結構無關：核心清單、執行期複本、介面資產、程序辨識、根目錄偵測在「檔案都在根目錄」與「搬進 src/」兩種結構下都要運作。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { coreFiles, coreHash } from '../release.mjs';
import { runtimeEntries } from '../runtime.mjs';
import { createAssets, hashAssets, ASSET_FILES, altAssetPath } from '../assets.mjs';
import { runsDevhubFrom } from '../serverctl.mjs';
import { findRoot, ROOT } from '../paths.mjs';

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

test('runtimeEntries：新結構（src/、config/）與舊結構（根目錄 .mjs、ui/、index.html）都收，其他一律不收', () => {
  const oldRoot = dir(), newRoot = dir();
  for (const f of ['devhub.mjs', 'lib.mjs', 'index.html', 'icon.svg', 'apple-touch-icon.png', 'services.example.json', 'package.json', 'package-lock.json', 'ui/tokens.css', 'test/a.test.mjs', 'docs/x.md', 'bin/devhub.mjs', 'packages/installer/package.json']) write(oldRoot, f);
  for (const f of ['devhub.mjs', 'src/server/main.mjs', 'src/ui/index.html', 'src/ui/assets/icon.svg', 'src/ui/i18n/en.mjs', 'config/services.example.json', 'package.json', 'package-lock.json', 'test/a.test.mjs', 'docs/x.md', 'bin/devhub.mjs', 'packages/installer/package.json']) write(newRoot, f);
  assert.deepEqual(runtimeEntries(oldRoot), ['apple-touch-icon.png', 'devhub.mjs', 'icon.svg', 'index.html', 'lib.mjs', 'package-lock.json', 'package.json', 'services.example.json', 'ui/tokens.css']);
  assert.deepEqual(runtimeEntries(newRoot), ['config/services.example.json', 'devhub.mjs', 'package-lock.json', 'package.json', 'src/server/main.mjs', 'src/ui/assets/icon.svg', 'src/ui/i18n/en.mjs', 'src/ui/index.html']);
});

/** 建一個版本目錄：layout 'old'＝介面檔在根目錄與 ui/，'new'＝全在 src/ui/。 */
function versionDir(parent, name, { version, layout, core = 1 }) {
  const d = path.join(parent, name);
  write(d, 'package.json', JSON.stringify({ name: 'devhub', version, devhub: { coreVersion: core, coreHash: 'x' } }));
  for (const f of ASSET_FILES) write(d, layout === 'new' ? altAssetPath(f) : f, `${f}:${version}`);
  return d;
}

test('介面資產：新舊結構的版本目錄都找得到、讀得到；兩種結構同內容的雜湊相同', () => {
  const parent = dir(), run = versionDir(dir(), 'run', { version: '1.0.0', layout: 'old' });
  versionDir(parent, '1.0.0', { version: '1.0.0', layout: 'old' });
  let t = 0;
  const a = createAssets({ runtimeRoot: run, sourceRoot: path.join(parent, '1.0.0'), version: '1.0.0', coreVersion: 1, now: () => t });
  assert.equal(a.current().version, '1.0.0');
  versionDir(parent, '1.1.0', { version: '1.1.0', layout: 'new' }); t += 3000;
  assert.equal(a.current().version, '1.1.0', '新結構的目錄也是候選');
  for (const f of ASSET_FILES) assert.equal(a.read(f).toString(), `${f}:1.1.0`, f);
  const o = versionDir(dir(), 'o', { version: '2.0.0', layout: 'old' }), nw = versionDir(dir(), 'n', { version: '2.0.0', layout: 'new' });
  assert.equal(hashAssets(o), hashAssets(nw));
  assert.deepEqual(['index.html', 'stackstate.mjs', 'ui/i18n.mjs', 'ui/tokens.css', 'icon.svg', 'apple-touch-icon.png'].map(altAssetPath),
    ['src/ui/index.html', 'src/ui/stackstate.mjs', 'src/ui/i18n.mjs', 'src/ui/tokens.css', 'src/ui/assets/icon.svg', 'src/ui/assets/apple-touch-icon.png']);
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
