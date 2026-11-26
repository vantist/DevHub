---
description: 重啟目前 worktree 的 devhub 服務並確認都已啟動
argument-hint: "[服務（名稱、port、/路徑）...]"
---

執行 `node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs" restart --here --json $ARGUMENTS`（指定了服務就是只重啟那些；服務可用 key、port 如 `5411`、路徑 `/demoapi` 或顯示名稱，要在目前 worktree 啟動時加 `--here`）。

回報每個服務的 `status` 與 port；失敗時附 `logTail` 的重點。exit code 3、4、5 依 devhub skill 處理：停下並回報使用者，不要自行啟動 devhub、不要加 `--force-switch`。
