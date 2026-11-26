---
description: 查看 devhub 管理的服務狀態（唯讀）
argument-hint: "[服務（名稱、port、/路徑）|組合]"
---

執行 `node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs" status --json $ARGUMENTS`，整理成表格：服務、狀態、port、worktree、是否被保留（claim）。exit code 4 表示 devhub 未執行，回報使用者。
