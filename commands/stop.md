---
description: 停止 devhub 伺服器（不會停止它管理的服務）
---

執行 `node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs" server stop --json`。

回報是否已停止。它管理的服務會維持執行；沒有 server.json 記錄的實例（例如從 clone 直接啟動）不會被停止，原樣回報錯誤，請使用者自行處理。
