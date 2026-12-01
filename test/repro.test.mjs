// 可重現環境：.env 解析、envFile 合併優先序與遮蔽、版本需求比對、版本檔解析、requires 檢查。
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEnvFile, normalizeEnvFile, envFileForStore, loadEnvFiles, mergeServiceEnv, maskEnv, parseRange, satisfies, extractVersion, normalizeRequires, detectRequires, checkRequires, readToolVersion, suggestFix } from '../src/server/repro.mjs';

const enoent = () => Object.assign(new Error('no such file'), { code: 'ENOENT' });
const memfs = (files) => ({ read: (p) => { p = p.replace(/\\/g, '/'); if (!(p in files)) throw enoent(); return files[p]; } });
const V = (s) => s.split('.').map(Number);

// ---------- .env ----------
test('parseEnvFile：註解、export、引號、行內註解、跳脫、空值', () => {
  const r = parseEnvFile(`\uFEFF# 註解\n\nA=1\nexport B = two words  \nC="x y # not comment\\nnext"\nD='raw $HOME \\n'\nE=val # comment\nF=\nG=a#b\r\nH="q\\"uote"\n`);
  assert.deepEqual(r, { A: '1', B: 'two words', C: 'x y # not comment\nnext', D: 'raw $HOME \\n', E: 'val', F: '', G: 'a#b', H: 'q"uote' });
});
test('parseEnvFile：後面的同名變數覆蓋前面；格式錯誤只指出行號、不回顯值', () => {
  assert.deepEqual(parseEnvFile('A=1\nA=2'), { A: '2' });
  assert.throws(() => parseEnvFile('OK=1\nsecret-value-oops'), (e) => /第 2 行/.test(e.message) && !e.message.includes('secret-value'));
  assert.throws(() => parseEnvFile('A="unterminated'), /第 1 行的雙引號沒有結尾/);
  assert.throws(() => parseEnvFile("A='x"), /單引號沒有結尾/);
  assert.throws(() => parseEnvFile('1BAD=x'), /第 1 行/);
});

// ---------- envFile ----------
test('normalizeEnvFile：字串／清單／物件、預設 required、拒絕絕對路徑與 ..；存回設定盡量精簡', () => {
  assert.equal(normalizeEnvFile(undefined), undefined);
  assert.equal(normalizeEnvFile([]), undefined);
  assert.deepEqual(normalizeEnvFile('.env'), [{ path: '.env', required: true }]);
  assert.deepEqual(normalizeEnvFile(['.env', { path: '.env.local', required: false }]), [{ path: '.env', required: true }, { path: '.env.local', required: false }]);
  for (const bad of ['/etc/passwd', '../x', ['a', '../b'], [{ path: '' }], [{ path: 'a', required: 'no' }], [5]]) assert.throws(() => normalizeEnvFile(bad), /envFile/);
  assert.equal(envFileForStore(normalizeEnvFile('.env')), '.env');
  assert.deepEqual(envFileForStore(normalizeEnvFile(['.env', '.env.dev'])), ['.env', '.env.dev']);
  assert.deepEqual(envFileForStore(normalizeEnvFile(['.env', { path: '.env.local', required: false }])), ['.env', { path: '.env.local', required: false }]);
});
test('loadEnvFiles：後面的檔覆蓋前面、記錄來源；required:false 不存在就略過；必要的不存在要明確報錯', () => {
  const fsx = memfs({ '/wt/.env': 'A=1\nB=base\nTOKEN=abc', '/wt/.env.dev': 'B=dev\nC=3' });
  const r = loadEnvFiles('/wt', normalizeEnvFile(['.env', '.env.dev', { path: '.env.local', required: false }]), fsx);
  assert.deepEqual(r.vars, { A: '1', B: 'dev', TOKEN: 'abc', C: '3' });
  assert.deepEqual(r.sources, { A: '.env', B: '.env.dev', TOKEN: '.env', C: '.env.dev' });
  assert.throws(() => loadEnvFiles('/wt', normalizeEnvFile('.env.prod'), fsx), /envFile 找不到：\.env\.prod.*required/);
  assert.throws(() => loadEnvFiles('/wt', normalizeEnvFile('.env'), { read: () => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); } }), /無法讀取.*denied/);
  assert.throws(() => loadEnvFiles('/wt', normalizeEnvFile('.env'), memfs({ '/wt/.env': 'bad line' })), /envFile \.env：第 1 行/);
});
test('mergeServiceEnv：設定檔 env 優先於 envFile；來源標示正確', () => {
  const fr = { vars: { A: 'file', B: 'file' }, sources: { A: '.env', B: '.env' } };
  const m = mergeServiceEnv(fr, { B: 'cfg', C: 'cfg' });
  assert.deepEqual(m.vars, { A: 'file', B: 'cfg', C: 'cfg' });
  assert.deepEqual(m.sources, { A: '.env', B: 'env', C: 'env' });
  assert.deepEqual(mergeServiceEnv({ vars: {}, sources: {} }, undefined).vars, {});
});
test('maskEnv：名稱像秘密的值遮成 ***，空值與一般變數原樣', () => {
  assert.deepEqual(maskEnv({ DB_PASSWORD: 'p', API_KEY: 'k', GITHUB_TOKEN: 't', AUTH_URL: 'u', EMPTY_TOKEN: '', NODE_ENV: 'dev', PORT: '5000' }),
    { DB_PASSWORD: '***', API_KEY: '***', GITHUB_TOKEN: '***', AUTH_URL: '***', EMPTY_TOKEN: '', NODE_ENV: 'dev', PORT: '5000' });
});

// ---------- 版本比對 ----------
test('extractVersion：各工具的輸出格式', () => {
  assert.deepEqual(extractVersion('v22.11.0\n'), [22, 11, 0]);
  assert.deepEqual(extractVersion('10.0.100'), [10, 0, 100]);
  assert.deepEqual(extractVersion('Python 3.12.1'), [3, 12, 1]);
  assert.deepEqual(extractVersion('go version go1.22.1 darwin/arm64'), [1, 22, 1]);
  assert.deepEqual(extractVersion('openjdk version "21.0.1" 2023-10-17'), [21, 0, 1]);
  assert.deepEqual(extractVersion('v20'), [20, 0, 0]);
  assert.equal(extractVersion('no digits'), null);
});
test('satisfies：前綴、比較子、^、~、x、組合', () => {
  const t = (v, r, want) => assert.equal(satisfies(V(v), r), want, `${v} vs ${r}`);
  t('22.11.0', '22', true); t('23.0.0', '22', false); t('22.1.5', '22.1', true); t('22.2.0', '22.1', false); t('22.1.0', '22.1.0', true); t('22.1.1', '22.1.0', false);
  t('22.4.0', '22.x', true); t('22.4.0', 'v22', true);
  t('22.0.0', '>=22', true); t('21.9.9', '>=22', false); t('22.1.0', '>=22.2', false); t('22.2.0', '>=22.2', true);
  t('22.9.0', '>22', false); t('23.0.0', '>22', true); t('22.9.9', '<=22', true); t('23.0.0', '<=22', false); t('21.9.9', '<22', true); t('22.0.0', '<22', false);
  t('22.5.0', '>=22 <24', true); t('24.0.0', '>=22 <24', false); t('22.5.0', '>=22, <24', true);
  t('22.5.1', '^22.1', true); t('23.0.0', '^22.1', false); t('22.0.9', '^22.1', false);
  t('22.1.9', '~22.1', true); t('22.2.0', '~22.1', false); t('22.1.0', '~22.1.5', false);
  t('10.0.100', '^10.0.100', true); t('10.0.201', '^10.0.100', true); t('9.0.300', '^10.0.100', false); t('11.0.0', '^10.0.100', false);
});
test('parseRange：無法解析的寫法丟錯', () => {
  for (const bad of ['', 'lts/*', 'latest', 'system', '>=', 'abc']) assert.throws(() => parseRange(bad), /版本需求|無法解析/, bad);
  assert.deepEqual(parseRange('>=22.1 <24'), [{ op: '>=', parts: [22, 1] }, { op: '<', parts: [24] }]);
  assert.deepEqual(parseRange('22.x'), [{ op: '=', parts: [22] }]);
});
test('normalizeRequires：標準化、別名、拒絕壞版本與壞名稱', () => {
  assert.equal(normalizeRequires(undefined), undefined);
  assert.equal(normalizeRequires({}), undefined);
  assert.deepEqual(normalizeRequires({ node: '>=22', dotnet: 10, nodejs: ' 20 ' }), { node: '20', dotnet: '10' });
  assert.throws(() => normalizeRequires(['node']), /requires 必須是/);
  assert.throws(() => normalizeRequires({ node: 'lts/*' }), /requires\.node/);
  assert.throws(() => normalizeRequires({ node: true }), /requires\.node 必須是版本需求文字/);
  assert.throws(() => normalizeRequires({ 'no de': '1' }), /工具名稱無效/);
});

// ---------- 版本檔 ----------
test('detectRequires：.nvmrc／.node-version／global.json／.tool-versions／mise.toml', () => {
  const d = (files, dirs = ['/wt']) => detectRequires(dirs, memfs(files));
  assert.deepEqual(d({ '/wt/.nvmrc': 'v22.11.0\n' }), [{ tool: 'node', spec: 'v22.11.0', source: '.nvmrc', verifiable: true }]);
  assert.equal(d({ '/wt/.node-version': '# c\n20\n' })[0].spec, '20');
  assert.deepEqual(d({ '/wt/global.json': '{"sdk":{"version":"10.0.100","rollForward":"latestFeature"}}' }), [{ tool: 'dotnet', spec: '^10.0.100', source: 'global.json', verifiable: true }]);
  assert.deepEqual(d({ '/wt/global.json': '{}' }), []);
  assert.throws(() => d({ '/wt/global.json': '{bad' }), /global\.json 不是有效的 JSON/);
  const tv = d({ '/wt/.tool-versions': '# x\nnodejs 22.1.0 20.0.0\ngolang 1.22\ndotnet 10.0.100 # c\nterraform 1.7\npython system\n' });
  assert.deepEqual(tv.map((x) => [x.tool, x.spec, x.verifiable]), [['node', '22.1.0', true], ['go', '1.22', true], ['dotnet', '10.0.100', true], ['python', 'system', false]]); // terraform 不是認得的工具
  const mise = d({ '/wt/mise.toml': '[env]\nNODE=1\n[tools]\nnode = "22"\npython = ["3.12", "3.11"]\n"dotnet" = { version = "10", other = 1 }\ngo = \'1.22\' # c\n"npm:foo" = "1"\n[settings]\nruby = "3"\n' });
  assert.deepEqual(mise.map((x) => [x.tool, x.spec]), [['node', '22'], ['python', '3.12'], ['dotnet', '10'], ['go', '1.22']]);
});
test('detectRequires：lts/* 等無法比對的寫法標為 verifiable=false；cwd 優先於 worktree 根；同工具只取最先找到的', () => {
  assert.equal(detectRequires(['/wt'], memfs({ '/wt/.nvmrc': 'lts/*' }))[0].verifiable, false);
  const r = detectRequires(['/wt/api', '/wt'], memfs({ '/wt/api/.nvmrc': '20', '/wt/.nvmrc': '22', '/wt/global.json': '{"sdk":{"version":"9.0.100"}}' }));
  assert.deepEqual(r.map((x) => [x.tool, x.spec, x.source]), [['node', '20', 'api/.nvmrc'], ['dotnet', '^9.0.100', 'global.json']]);
  assert.deepEqual(detectRequires(['/wt'], memfs({})), []);
  // mise.toml 優先於 .nvmrc
  assert.equal(detectRequires(['/wt'], memfs({ '/wt/mise.toml': '[tools]\nnode="22"', '/wt/.nvmrc': '18' }))[0].spec, '22');
});

// ---------- 檢查 ----------
const fakeRun = (installed) => async (file, args) => {
  const v = installed[file];
  if (!v) throw Object.assign(new Error('not found'), { code: 'ENOENT' });
  return { stdout: v.out ?? '', stderr: v.err ?? '' };
};
test('readToolVersion：stdout、java 的 stderr、python 退而求其次、找不到為 null', async () => {
  assert.equal(await readToolVersion('node', fakeRun({ node: { out: 'v22.11.0\n' } })), '22.11.0');
  assert.equal(await readToolVersion('java', fakeRun({ java: { err: 'openjdk version "21.0.1"' } })), '21.0.1');
  assert.equal(await readToolVersion('python', fakeRun({ python: { out: 'Python 3.12.1' } })), '3.12.1');
  assert.equal(await readToolVersion('node', fakeRun({})), null);
  assert.equal(await readToolVersion('node', fakeRun({ node: { out: 'garbage' } })), null);
});
test('checkRequires：requires 不符為 errors（含建議）、版本檔偵測不符只是 warnings、符合與無法比對不報', async () => {
  const run = fakeRun({ node: { out: 'v20.1.0' }, dotnet: { out: '10.0.100' }, python3: { out: 'Python 3.12.1' } });
  const r = await checkRequires({
    explicit: { node: '>=22', dotnet: '10' },
    detected: [{ tool: 'node', spec: '18', source: '.nvmrc', verifiable: true }, { tool: 'python', spec: '3.11', source: '.tool-versions', verifiable: true }, { tool: 'go', spec: 'system', source: '.tool-versions', verifiable: false }],
    run, hasMise: async () => true,
  });
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0], /需要 node >=22（來源 requires）.*目前是 20\.1\.0.*nvm install 22.*mise use node@22.*mise exec node@22 -- .*不會自動安裝/);
  assert.equal(r.warnings.length, 1); // node 的偵測被 explicit 蓋過；只剩 python 3.11 vs 3.12
  assert.match(r.warnings[0], /python 3\.11（來源 \.tool-versions）/);
  const byTool = Object.fromEntries(r.checks.map((c) => [c.tool, c]));
  assert.equal(byTool.node.ok, false); assert.equal(byTool.dotnet.ok, true); assert.equal(byTool.go.ok, null); assert.equal(byTool.go.found, null);
});
test('checkRequires：工具沒裝 → 不符（found 為 null，建議文字說找不到）；全部符合時沒有訊息', async () => {
  const r = await checkRequires({ explicit: { deno: '2' }, run: fakeRun({}) });
  assert.match(r.errors[0], /找不到這個工具.*mise use deno@2/);
  const ok = await checkRequires({ explicit: { node: '22' }, run: fakeRun({ node: { out: 'v22.0.0' } }) });
  assert.deepEqual([ok.errors, ok.warnings], [[], []]);
  assert.match(suggestFix({ tool: 'dotnet', spec: '>=10', found: '9.0.1' }), /安裝 \.NET SDK 10/);
});

// 文件與介紹首頁列出的工具／版本檔必須與 repro.mjs 一致：新增工具卻忘了更新文件時失敗
test('文件與介紹首頁列出的版本檢查工具與版本檔與 repro.mjs 一致', async () => {
  const fs = await import('node:fs');
  const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  // 直接解析 repro.mjs 原始碼，不為了測試而 export（repro.mjs 是核心檔案，改動會觸發 coreVersion 升版）
  const list = (name) => [...new RegExp(`const ${name} = \\[([^\\]]*)\\]`).exec(read('src/server/repro.mjs'))[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const KNOWN_TOOLS = list('KNOWN_TOOLS'), VERSION_FILES = list('VERSION_FILES');
  assert.ok(KNOWN_TOOLS.length >= 13 && VERSION_FILES.length >= 6);
  const codes = (s) => [...s.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  const firstCol = (md, header) => {
    const lines = md.split('\n'), i = lines.findIndex((l) => l.startsWith('|') && l.includes(header));
    const rows = [];
    for (let k = i + 2; k < lines.length && lines[k].startsWith('|'); k++) rows.push(lines[k].split('|')[1]);
    return rows.map(codes).flat();
  };
  for (const [f, tools, files] of [['docs/configuration.md', '取版本指令', '自動偵測的版本檔'], ['docs/en/configuration.md', 'Version command', 'Auto-detected version file']]) {
    const md = read(f);
    assert.deepEqual(firstCol(md, tools).sort(), [...KNOWN_TOOLS].sort(), f);
    assert.deepEqual(firstCol(md, files), VERSION_FILES, f);
  }
  for (const f of ['site/index.html', 'site/en/index.html', 'site/ja/index.html', 'site/ko/index.html']) {
    const html = read(f);
    const tags = (kind) => [...new RegExp(`data-tags="${kind}">(.*)</p>`).exec(html)[1].matchAll(/<code>([^<]+)<\/code>/g)].map((m) => m[1]);
    assert.deepEqual(tags('tools'), KNOWN_TOOLS, f);
    assert.deepEqual(tags('files'), VERSION_FILES, f);
  }
});
