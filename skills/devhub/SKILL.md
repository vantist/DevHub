---
name: devhub
description: 在實作階段需要重啟、啟動、停止本機 dev server 來測試，或查服務狀態與 Log、管理 devhub 的服務與組合時使用（devhub CLI）。
---

# devhub

`devhub` CLI 控制擁有者本機的 dev server 管理工具。測試前用它啟動你所在 worktree 的服務，測完釋放。

## 流程

1. 在你的 worktree 目錄（子目錄也可）執行：`devhub restart --here --json`。
   完成標準：exit 0 且 JSON `ok: true`、每個 step 的 `status` 是 `up`。同一次呼叫已自動保留（claim）這些服務，其他 agent 無法切走。
2. 用 `status --json` 取得 port 與 pid；服務位址以回傳的 `port` 為準。
3. 失敗時，輸出內含失敗服務 Log 的最後 50 行（`logTail`）。先讀它，修好再重跑步驟 1；需要更多用 `devhub logs <服務> --tail 200`。
4. 測完：`devhub release --here`。完成標準：`devhub claims` 沒有你的保留。

只改單一服務時：`devhub restart <服務> --here`。服務有 prestart 且依賴剛改的檔案時加 `--rebuild`。

## exit code

| code | 意思 | 你的動作 |
|---|---|---|
| 0 | 成功 | 繼續 |
| 1 | 失敗（啟動後結束、逾時、驗證錯誤） | 讀錯誤與 `logTail`，修正後重試 |
| 2 | 用法錯誤 | 對照 `devhub --help` |
| 3 | 衝突：服務正被執行中的組合用在另一個 worktree | 停下，回報使用者；使用者同意切換才加 `--force-switch` |
| 4 | 連不到 devhub | 回報使用者，附錯誤訊息裡的啟動指令 |
| 5 | 服務被其他 session 保留（JSON 的 `claims` 列出持有者與到期時間） | 停下，回報使用者；等到期或持有者 release |

遇到 3 或 5 就回報，由使用者決定；`--force-switch` 只在使用者明說時使用。

## 常用指令

```sh
devhub status [服務|組合] --json        # 狀態、port、pid、worktree、uptime、external（外部佔用）；kind 為 container／compose 的是 Podman 容器（無 pid、worktree，可能有 health 與 members）
devhub start|stop|restart <服務...> [--here | --worktree <路徑>] [--no-wait] [--timeout 秒] [--rebuild] [--takeover]
devhub restart --here                   # 目前 repo 的全部服務，依角色順序（後端先）
devhub logs <服務> [--tail N] [--since <ISO>] [--follow]
devhub rebuild <服務> [--restart]
devhub claim <服務...|--here> [--ttl 30m]   # 保留預設 30 分鐘，上限 4 小時；claim renew 延長
devhub release [服務...|--here]  /  devhub claims
devhub stack list|show|start|stop|restart <名稱>
devhub worktrees [--repo <名稱>]  /  devhub proxy status  /  devhub audit [--service <key>]
```

- `--json` 在成功與失敗時都輸出單一 JSON；失敗為 `{"ok":false,"error":...}`。
- 被外部程序占用的服務（`external: true`）需要 `--takeover` 才會停止或接管；系統程序占用一律不可操作。
- 設定管理：`devhub service show|add|update|delete`、`devhub stack create|update|delete`，以 JSON 傳入（`--file` 或 stdin）。`service update` 是整份取代：先 `service show <key> --json` 取得 `conf`，修改後送回。

## 身分

呼叫會標示為 `agent:<名稱>`（`--actor` 或 `DEVHUB_ACTOR`，預設 `agent`），出現在介面與稽核紀錄。session 由 actor 與 worktree 自動推導；同一個 worktree 的重複呼叫屬於同一個 session。
