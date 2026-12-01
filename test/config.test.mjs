import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPlatform } from '../src/shared/platform.mjs';
import { configPath, ensureConfig, expandHome } from '../src/shared/config.mjs';
import { writeJsonAtomic } from '../src/shared/lib.mjs';
import { assertMode } from './platform-helpers.mjs';
import { fileURLToPath } from 'node:url';

const example = fileURLToPath(new URL('../config/services.example.json', import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-cfg-'));

test('configPath：預設 ~/.config/devhub/services.json；DEVHUB_CONFIG 覆寫（含 ~ 與相對路徑）', () => {
  assert.equal(configPath({}, '/home/u', createPlatform({ platform: 'linux' })), '/home/u/.config/devhub/services.json');
  assert.equal(configPath({ DEVHUB_CONFIG: '/etc/x/s.json' }, '/home/u'), path.resolve('/etc/x/s.json'));
  assert.equal(configPath({ DEVHUB_CONFIG: '~/my/s.json' }, '/home/u'), path.resolve(path.join('/home/u', 'my/s.json')));
  assert.equal(configPath({ DEVHUB_CONFIG: 'rel/s.json' }, '/home/u'), path.resolve('rel/s.json'));
  assert.equal(path.normalize(expandHome('~', '/h')), path.normalize('/h')); assert.equal(expandHome('/abs', '/h'), '/abs'); assert.equal(expandHome('~x/y', '/h'), '~x/y');
});

test('ensureConfig：找不到設定時從範例建立（目錄 700、檔案 600）；已存在則完全不動', () => {
  const dir = tmp();
  const file = path.join(dir, 'sub', 'services.json');
  assert.deepEqual(ensureConfig({ file, example }), { created: true });
  const want = JSON.parse(fs.readFileSync(example, 'utf8'));
  if (process.platform === 'win32') { delete want.proxy.cfEnvFile; delete want.proxy.certDir; } // Windows 不寫死 POSIX 的 ~/.config/devhub，改用 %APPDATA%\\devhub 預設
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), want);
  assertMode(fs.statSync(file).mode & 0o777, 0o600);
  assertMode(fs.statSync(path.dirname(file)).mode & 0o777, 0o700);
  fs.writeFileSync(file, '{"mine":true}');
  assert.deepEqual(ensureConfig({ file, example }), { created: false });
  assert.equal(fs.readFileSync(file, 'utf8'), '{"mine":true}'); // 使用者內容不被覆蓋
  fs.rmSync(dir, { recursive: true });
});

test('ensureConfig：範例不存在時丟錯、不留下空檔', () => {
  const dir = tmp();
  const file = path.join(dir, 's.json');
  assert.throws(() => ensureConfig({ file, example: path.join(dir, 'nope.json') }));
  assert.equal(fs.existsSync(file), false);
  fs.rmSync(dir, { recursive: true });
});

test('範例設定：通用內容（不含個人主機名稱或路徑），且 proxy.host 為空所以預設不啟用代理', () => {
  const text = fs.readFileSync(example, 'utf8');
  const cfg = JSON.parse(text);
  assert.equal(cfg.proxy.host, '');
  assert.ok(Object.keys(cfg.services).length >= 2 && Object.keys(cfg.stacks).length >= 1);
  assert.doesNotMatch(text, /\/Users\/|\/home\//i);
});

test('寫入設定走原子寫入並維持 600（服務／組合編輯都用這條路徑）', () => {
  const dir = tmp();
  const file = path.join(dir, 'services.json');
  ensureConfig({ file, example });
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  raw.stacks['新組合'] = ['myApi'];
  writeJsonAtomic(file, raw, { mode: 0o600 });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).stacks['新組合'], ['myApi']);
  assertMode(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(fs.readdirSync(dir), ['services.json']); // 沒有殘留暫存檔
  fs.rmSync(dir, { recursive: true });
});
