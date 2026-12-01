import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatElapsed, elapsedText, tickElapsed } from '../src/ui/uptime.mjs';

test('formatElapsed：秒、分、時分格式與邊界', () => {
  assert.equal(formatElapsed(16_000), '16s');
  assert.equal(formatElapsed(59_999), '59s');
  assert.equal(formatElapsed(60_000), '1m');
  assert.equal(formatElapsed(4 * 60_000 + 59_000), '4m');
  assert.equal(formatElapsed(3600_000), '1h0m');
  assert.equal(formatElapsed((83) * 60_000), '1h23m');
  assert.equal(formatElapsed((2 * 60 + 56) * 60_000), '2h56m');
  assert.equal(formatElapsed(-5000), '0s'); // 時鐘微調不出現負數
});

test('elapsedText：停止中以秒顯示並帶前綴', () => {
  assert.equal(elapsedText(0, 90_000, 's', '停止中 '), '停止中 90s');
  assert.equal(elapsedText(0, 90_000), '1m');
});

test('tickElapsed：只在文字改變時寫入', () => {
  const mk = (since, fmt, pre, text) => ({ dataset: { since: String(since), fmt, pre }, textContent: text });
  const els = [mk(0, undefined, undefined, '59s'), mk(0, 's', '停止中 ', '停止中 60s')];
  const root = { querySelectorAll: () => els };
  assert.equal(tickElapsed(root, 60_000), 1); // 第一個 59s→1m；第二個沒變
  assert.equal(els[0].textContent, '1m');
  assert.equal(tickElapsed(root, 60_500), 0); // 同一秒內不寫
});

test('tickElapsed：data-until 倒數，到期後停在 0s', () => {
  const el = { dataset: { until: String(125_000) }, textContent: '' };
  const root = { querySelectorAll: () => [el] };
  tickElapsed(root, 5_000);
  assert.equal(el.textContent, '2m');
  tickElapsed(root, 130_000);
  assert.equal(el.textContent, '0s');
});
