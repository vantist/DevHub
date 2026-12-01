#!/usr/bin/env node
// 核心檔案雜湊：node scripts/core-hash.mjs 顯示目前狀態；--bump 把 package.json 的 devhub.coreVersion +1 並寫入新的 coreHash。
// 何時用：改了核心檔案（見 release.mjs 的 coreFiles）之後；只改介面、CLI、文件不必。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { coreFiles, coreHash, readRelease } from '../src/shared/release.mjs';
import { CONFIG_SCHEMA, STATE_SCHEMA } from '../src/server/migrate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'package.json');
const cur = readRelease(root), hash = coreHash(root);
if (process.argv.includes('--bump')) {
  if (cur.coreHash === hash && cur.configSchema === CONFIG_SCHEMA && cur.stateSchema === STATE_SCHEMA) { console.log(`核心沒有變更（coreVersion ${cur.coreVersion}，${hash}），未修改`); process.exit(0); }
  const text = fs.readFileSync(file, 'utf8'), pkg = JSON.parse(text);
  pkg.devhub = { coreVersion: (cur.coreVersion ?? 0) + 1, coreHash: hash, configSchema: CONFIG_SCHEMA, stateSchema: STATE_SCHEMA };
  fs.writeFileSync(file, JSON.stringify(pkg, null, text.match(/^\{\n( +)"/)?.[1].length ?? 2) + '\n');
  console.log(`coreVersion ${cur.coreVersion} → ${pkg.devhub.coreVersion}，coreHash ${hash}`);
} else {
  console.log(`coreVersion ${cur.coreVersion}，宣告 ${cur.coreHash}，目前 ${hash}${cur.coreHash === hash ? '（一致）' : '（核心已變更：請執行 node scripts/core-hash.mjs --bump）'}`);
  console.log(`核心檔案：${coreFiles(root).join(' ')}`);
}
