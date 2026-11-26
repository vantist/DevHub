---
description: 讀取 devhub 服務的最後 Log
argument-hint: "<服務（名稱、port、/路徑）> [--tail N]"
---

執行 `node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs" logs $ARGUMENTS`（沒給 `--tail` 時加 `--tail 100`；不要用 `--follow`），摘出錯誤與關鍵訊息。
