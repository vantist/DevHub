// AI 建議面板的純邏輯（瀏覽器與測試共用）：建議套用後的設定、差異預覽、對應的既有 API 請求。
// AI 只提出建議；寫入一律經既有 API（POST／PUT /api/services、/api/stacks），由伺服器完整驗證。

/**
 * 建議套用後的完整設定。服務 update：以目前（未遮蔽的）設定為底，逐欄覆蓋，env／environment 逐個變數合併；組合為 members。
 * @param {{target:'service'|'stack', action:'add'|'update', key:string, value:object}} change
 * @param {object|null} current 目前的設定（服務為 conf；組合為成員陣列）；新增時為 null
 */
export function mergedValue(change, current) {
  if (change.target === 'stack') return { members: [...change.value.members] };
  if (change.action === 'add' || !current) return { ...change.value };
  const out = { ...current, ...change.value };
  for (const k of ['env', 'environment']) if (change.value[k] && current[k]) out[k] = { ...current[k], ...change.value[k] };
  return out;
}

/**
 * 套用一項建議要呼叫的既有 API。服務的 PUT 是整份取代，所以 body 是合併後的完整設定。
 * @returns {{method:string, url:string, body:object}}
 */
export function applyRequest(change, current) {
  const v = mergedValue(change, current), k = encodeURIComponent(change.key);
  if (change.target === 'stack') return change.action === 'add' ? { method: 'POST', url: '/api/stacks', body: { name: change.key, ...v } } : { method: 'PUT', url: `/api/stacks/${k}`, body: { name: change.key, ...v } };
  return change.action === 'add' ? { method: 'POST', url: '/api/services', body: { key: change.key, ...v } } : { method: 'PUT', url: `/api/services/${k}`, body: v };
}

/** 差異預覽用的穩定文字：物件鍵排序、縮排 2；env 值遮蔽交給呼叫端（顯示用的 current 傳遮蔽過的版本）。 */
export function stableJson(v) {
  const sort = (x) => (Array.isArray(x) ? x.map(sort) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sort(x[k])])) : x);
  return v === undefined || v === null ? '' : JSON.stringify(sort(v), null, 2);
}

/**
 * 行差異（LCS）：[{op:' '|'-'|'+', text}]。設定檔只有數十行，O(n·m) 足夠。
 * @param {string} a 原文字
 * @param {string} b 新文字
 */
export function diffLines(a, b) {
  const x = a ? a.split('\n') : [], y = b ? b.split('\n') : [];
  const n = x.length, m = y.length, L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) { out.push({ op: ' ', text: x[i] }); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) out.push({ op: '-', text: x[i++] });
    else out.push({ op: '+', text: y[j++] });
  }
  while (i < n) out.push({ op: '-', text: x[i++] });
  while (j < m) out.push({ op: '+', text: y[j++] });
  return out;
}

/** 只留變動行與前後 ctx 行的上下文（其餘以 null 表示省略）。 */
export function compactDiff(lines, ctx = 2) {
  const keep = lines.map(() => false);
  lines.forEach((l, i) => { if (l.op !== ' ') for (let k = Math.max(0, i - ctx); k <= Math.min(lines.length - 1, i + ctx); k++) keep[k] = true; });
  const out = [];
  lines.forEach((l, i) => { if (keep[i]) out.push(l); else if (out.at(-1) !== null) out.push(null); });
  return out;
}

