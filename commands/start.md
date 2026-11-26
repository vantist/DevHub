---
description: 啟動 devhub 伺服器（背景執行，免 clone）
---

執行 `node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs" server start --json`。

回報結果：已啟動或已在執行（附 pid、root、version）。若 JSON 的 `notes` 有代理（443／80）綁定失敗的原因一併說明，管理 API 仍可使用；有 `hint` 時照 `relation` 轉告：`newer`（`updateAvailable` 為 true）才建議使用者執行 restart 換成這份 plugin 的版本；`same` 只是資訊（來源目錄不同），`older` 表示這份比執行中的舊，都不要建議重啟。exit code 6 表示 4999 被非 devhub 的程序占用，停下並回報使用者，不要自行結束該程序。
