import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAtBottom } from '../src/ui/logdock.mjs';

test('isAtBottom：底部、接近底部跟隨；往上捲停止', () => {
  assert.equal(isAtBottom(1000, 600, 400), true); // 剛好在底
  assert.equal(isAtBottom(1000, 570, 400), true); // 距底 30 < 40
  assert.equal(isAtBottom(1000, 500, 400), false); // 往上 100
  assert.equal(isAtBottom(300, 0, 400), true); // 內容不足一屏
});
