---
description: 啟用 devhub plugin 自動更新並檢查新版（會修改 ~/.claude/settings.json，先備份）
---

依序執行並回報結果：

1. `node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs" plugin autoupdate on`：啟用 Claude Code 的 marketplace 自動更新（冪等，已啟用不會寫檔；寫入前備份）。
2. `node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs" plugin check`：比對遠端與本機版本。

有新版時，把輸出中的更新指令轉告使用者，由使用者決定是否執行，不要自行更新；更新後需重開 Claude Code；輸出會說明這次更新需不需要重啟 devhub 伺服器（不需要就只要重新整理管理頁），需要時再請使用者重啟 devhub 伺服器（服務不受影響），不要自行重啟。檢查失敗時說明原因（常見：連不上 GitHub（網路或 proxy））。
