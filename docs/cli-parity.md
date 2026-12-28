---
title: "CLI 與介面功能對照"
---

[← 回 README](../README.md)｜[文件導覽](README.md)｜[English](en/cli-parity.md)

# CLI 與介面功能對照

介面與管理 API 的每個功能都能從 `devhub` CLI 操作，讓 agent 能自行管理 devhub。這張表是唯一的來源：`test/cli-parity.test.mjs` 解析 `src/server/main.mjs` 的 API 路由，每條路由都必須出現在這裡，且狀態是「已對齊」（CLI 指令必須真的存在、CLI 原始碼真的呼叫該路由）或「排除：理由」。新增 API 卻沒更新這張表與 CLI，測試會失敗。

「MCP」欄是 `devhub mcp`（見 [給 agent 使用](agents.md#mcp-server)）的對應：`tool action`，或「排除：理由」；測試解析 `src/cli/mcp.mjs` 的 tool 定義，欄位指到不存在的 tool 或 action、對應的 CLI 子指令不一致、每個 CLI 指令沒出現在表中、MCP 的 action 沒列在表中，都會失敗。

指令用法見 [給 agent 使用](agents.md) 或 `devhub <指令> --help`。

| 功能 | 介面位置 | API | CLI 指令 | MCP | 狀態 |
|---|---|---|---|---|---|
| 啟動服務 | 服務列「啟動」 | `POST /api/services/:key/start` | `devhub start <服務>` | `devhub_ops start` | 已對齊 |
| 重啟服務 | 服務列「重啟」 | `POST /api/services/:key/restart` | `devhub restart <服務>` | `devhub_ops restart` | 已對齊 |
| 停止服務 | 服務列「停止」 | `POST /api/services/:key/stop` | `devhub stop <服務>` | `devhub_ops stop` | 已對齊 |
| 強制停止 | 停止中的服務列「強制」 | `POST /api/services/:key/forcestop` | `devhub stop <服務> --force` | `devhub_ops stop` | 已對齊 |
| 接管被占用的 port | 服務列「接管」 | `POST /api/services/:key/takeover` | `devhub start <服務> --takeover` | `devhub_ops start` | 已對齊 |
| 重新建置（prestart；容器為重建映像） | 服務列「重新建置」 | `POST /api/services/:key/rebuild` | `devhub rebuild <服務>` | `devhub_ops rebuild` | 已對齊 |
| 改選 worktree（不啟停） | 服務列、專案列與組合卡片的 worktree 切換選單 | `POST /api/services/:key/select` | `devhub service select <服務> --worktree <路徑>` | `devhub_service select` | 已對齊 |
| 偵測尚未加入 devhub 的專案並推敲候選服務（唯讀，不寫入） | （尚無介面） | — | `devhub service suggest [--here]` | `devhub_service suggest` | CLI 專屬：直接掃描目前專案目錄的設定檔（只讀、不經管理 API）；若 devhub 在執行才多讀 `/api/state` 取 repo 與既有服務做衝突標示，沒在執行也能用 |
| 輸出可貼進專案 AGENTS.md／CLAUDE.md 的短說明（唯讀，不寫檔案） | （無介面） | — | `devhub agents-hint [--here]` | 排除：純文字給使用者貼上，只有 CLI | CLI 專屬：本機產生文字，`--here` 且 devhub 在執行時才讀 `/api/state` 取該專案的服務 key，沒在執行也能用 |
| 定時重啟時間（新增、移除、整份取代、清空；查看用 `service list`／`status` 或 `service restart-at <服務>`） | 服務編輯器「定時重啟」 | `PUT /api/services/:key/restart-at` | `devhub service restart-at <服務> [list\|add\|remove\|set\|clear] [HH:MM ...]` | `devhub_service restart-at` | 已對齊 |
| 服務清單 | 服務矩陣 | `GET /api/state` | `devhub service list` | `devhub_service list` | 已對齊 |
| 查看服務完整設定 | 服務編輯器 | `GET /api/state` | `devhub service show <服務>` | `devhub_service show`（一律遮蔽，沒有 `--reveal`） | 已對齊 |
| 環境快照（cwd、環境變數、envFile、工具版本、就緒探測） | 服務編輯器「環境快照」 | `GET /api/services/:key/env` | `devhub env <服務>` | `devhub_observe env` | 已對齊 |
| 新增服務 | 服務編輯器「新增」 | `POST /api/services` | `devhub service add` | `devhub_service add` | 已對齊 |
| 修改服務 | 服務編輯器「儲存」 | `PUT /api/services/:key` | `devhub service update <服務>` | `devhub_service update` | 已對齊 |
| 刪除服務 | 服務編輯器「刪除」 | `DELETE /api/services/:key` | `devhub service delete <服務> --yes` | `devhub_service delete`（需 confirm） | 已對齊 |
| 列出引擎上的容器 | 編輯器「從現有容器匯入」 | `GET /api/containers` | `devhub service containers` | `devhub_service containers` | 已對齊 |
| 匯入現有容器為服務 | 編輯器「從現有容器匯入」 | `GET /api/containers`<br>`POST /api/services` | `devhub service import-container <容器名稱>` | `devhub_service import-container` | 已對齊 |
| worktree 初始化：查看設定、服務覆蓋、合併後生效的設定與各 worktree 紀錄 | 頁首「worktree 初始化」 | `GET /api/worktree-init` | `devhub worktree-init show` | `devhub_worktree_init show` | 已對齊 |
| worktree 初始化：自動推敲（依服務；單一專案或所有專案，只列路徑；單一服務的設定建議在 `serviceProposals`，專案層 `proposal` 只放共用項目） | 頁首「worktree 初始化」帶入建議 | `GET /api/worktree-init?suggest=1` | `devhub worktree-init suggest` | `devhub_worktree_init suggest` | 已對齊 |
| worktree 初始化：寫入或移除專案層設定（`copy`、`deps`、`run`；單一或一次多個專案） | 頁首「worktree 初始化」儲存 | `PUT /api/worktree-init`（可附 `services` 一併寫入服務層；CLI 服務層用 `service update`） | `devhub worktree-init set` | `devhub_worktree_init set` | 已對齊 |
| worktree 初始化：單一服務推敲（只看該服務 cwd 與 envFile；可用未儲存的值） | 服務編輯器「worktree 初始化」帶入建議 | `GET /api/worktree-init/suggest?service=<key>`（或 `repo`＋`cwd`＋`envFile`） | `devhub worktree-init suggest --service <服務>` | `devhub_worktree_init suggest`（`service`） | 已對齊 |
| worktree 初始化：寫入服務層設定（`worktreeInit`：`copy`、`deps`、`run`） | 服務編輯器「worktree 初始化」儲存 | `PUT /api/services/:key` | `devhub service update <服務> --set 'worktreeInit={...}'` | `devhub_service update` | 已對齊 |
| worktree 初始化：對指定 worktree 手動重做 | （尚無介面） | `POST /api/worktree-init/:repo/apply` | `devhub worktree-init apply` | `devhub_worktree_init apply` | 已對齊 |
| 專案列：全部啟動／重啟 | 專案列「全部啟動」「全部重啟」 | `POST /api/groups/:name/start` | `devhub project start <專案>`<br>`devhub project restart <專案>` | `devhub_project start`<br>`devhub_project restart` | 已對齊 |
| 專案列：全部停止 | 專案列「全部停止」 | `POST /api/groups/:name/stop` | `devhub project stop <專案>` | `devhub_project stop` | 已對齊 |
| 專案清單 | 專案列 | `GET /api/state` | `devhub project list` | `devhub_project list` | 已對齊 |
| repo 清單（來源、主 checkout、目前目錄所在的 repo 是否已存進清單） | 頁首「更多」→「repo 清單」 | `GET /api/repos` | `devhub repo list` | `devhub_repo list` | 已對齊 |
| 把 repo 存進清單（設定檔 `repos`，存主 checkout） | 「repo 清單」的「存進清單」與「加入」 | `POST /api/repos` | `devhub repo add [路徑] [--name <名稱>]` | `devhub_repo add` | 已對齊 |
| 從清單移除 repo | 「repo 清單」的「移除」 | `DELETE /api/repos/:name` | `devhub repo remove <名稱>` | `devhub_repo remove` | 已對齊 |
| 衝突時沿用現有或切換 | 專案列、組合卡的衝突面板 | `POST /api/groups/:name/start`<br>`POST /api/stacks/:name/start` | `devhub project start <專案> --keep-existing`<br>`devhub stack start <名稱> --switch` | `devhub_project start`<br>`devhub_stack start` | 已對齊 |
| 組合清單與狀態 | 組合卡片 | `GET /api/state` | `devhub stack list`<br>`devhub stack show <名稱>` | `devhub_stack list`<br>`devhub_stack show` | 已對齊 |
| 組合：啟動／重啟 | 組合卡「啟動」「重啟」 | `POST /api/stacks/:name/start` | `devhub stack start <名稱>`<br>`devhub stack restart <名稱>` | `devhub_stack start`<br>`devhub_stack restart` | 已對齊 |
| 組合：停止 | 組合卡「停止」 | `POST /api/stacks/:name/stop` | `devhub stack stop <名稱>` | `devhub_stack stop` | 已對齊 |
| 建立組合（指定成員） | 組合編輯器 | `POST /api/stacks` | `devhub stack create <名稱> --members a,b` | `devhub_stack create` | 已對齊 |
| 由執行中服務建立組合 | 組合列「存成組合」 | `POST /api/stacks` | `devhub stack create <名稱> --from-running` | `devhub_stack create` | 已對齊 |
| 修改組合成員與順序 | 組合編輯器 | `PUT /api/stacks/:name` | `devhub stack update <名稱> --members a,b` | `devhub_stack update` | 已對齊 |
| 組合改名 | 組合編輯器 | `PUT /api/stacks/:name` | `devhub stack rename <舊名> <新名>` | `devhub_stack rename` | 已對齊 |
| 刪除組合 | 組合卡「刪除」 | `DELETE /api/stacks/:name` | `devhub stack delete <名稱> --yes` | `devhub_stack delete`（需 confirm） | 已對齊 |
| 服務狀態總覽 | 服務矩陣 | `GET /api/state` | `devhub status` | `devhub_observe status` | 已對齊 |
| worktree 清單與立即重新整理 | 頁首「重新整理」 | `GET /api/state` | `devhub worktrees --refresh` | `devhub_observe worktrees` | 已對齊 |
| 單一 repo 各 worktree 的未提交變更與最後 commit 時間 | 服務表格與組合卡片的 worktree 切換選單 | `GET /api/worktree-details?repo=<名稱>` | `devhub worktrees --repo <名稱> --details` | `devhub_observe worktrees`（`details`） | 已對齊 |
| 服務 Log（尾端） | 服務列「Log」 | `GET /api/logs/:key/text` | `devhub logs <服務> --tail N` | `devhub_observe logs` | 已對齊 |
| 服務 Log（持續追蹤） | Log 抽屜 | `GET /api/logs/:key` | `devhub logs <服務> --follow` | 排除：MCP 無法串流；改用 `devhub_observe logs` 的 `since` 參數輪詢 | 已對齊 |
| 清除 Log 畫面 | Log 抽屜「清除」 | — | — | — | 介面專屬：只清空畫面上的文字，不動 Log 檔，CLI 沒有對應操作 |
| Proxy Log（尾端） | 頁首 Proxy →「Log」 | `GET /api/proxy/logs/text` | `devhub proxy logs` | `devhub_proxy logs` | 已對齊 |
| Proxy Log（持續追蹤） | 頁首 Proxy →「Log」 | `GET /api/proxy/logs` | `devhub proxy logs --follow` | 排除：MCP 無法串流；改用 `devhub_proxy logs` 的 `since` 參數輪詢 | 已對齊 |
| 稽核紀錄查詢與篩選 | 頁首「活動紀錄」 | `GET /api/audit` | `devhub audit` | `devhub_observe audit` | 已對齊 |
| 保留（claim）服務 | （只有 agent 能保留） | `POST /api/claims` | `devhub claim <服務>` | `devhub_claim claim` | 已對齊 |
| 保留原因 | 服務列🔖下一行、被擋下時的確認對話框 | `POST /api/claims` 的 `reason`（必填） | `devhub claim <服務> --reason <文字>` | `devhub_claim claim` 的 `reason`（必填） | 已對齊 |
| 延長保留 | （只有 agent） | `POST /api/claims/:key/renew` | `devhub claim renew <服務>` | `devhub_claim renew` | 已對齊 |
| 解除自己的保留 | 服務列🔖、組合卡片服務 chip 的🔖 | `POST /api/claims/:key/release` | `devhub release <服務>` | `devhub_claim release` | 已對齊 |
| 列出保留 | 服務列🔖 | `GET /api/claims` | `devhub claims` | `devhub_claim list` | 已對齊 |
| 等待他人的保留 | （只有 agent；介面會提示「此服務被保留」） | `POST /api/claims`（CLI 輪詢重送，伺服器不需變更） | `devhub claim <服務> --wait-claim 5m` | `devhub_claim claim`（`waitClaim`，上限 5 分鐘） | 已對齊 |
| 人工解除他人的保留 | 服務列🔖、組合卡片服務 chip 的🔖（點兩次） | `POST /api/claims/:key/release` | `devhub release <服務> --override --yes` | `devhub_claim release`（需 confirm） | 已對齊 |
| 鎖定工作區 | worktree 旁的鎖頭、頁首「工作區鎖定」 | `POST /api/locks` | `devhub lock <路徑> --reason <文字>` | `devhub_lock lock` | 已對齊 |
| 解鎖工作區（別人的鎖要覆寫） | 頁首「工作區鎖定」（點兩次） | `POST /api/locks/release` | `devhub unlock <路徑> [--override]` | `devhub_lock unlock` | 已對齊 |
| 已鎖定工作區與寫死路徑的提醒 | 頁首「工作區鎖定」 | `GET /api/locks` | `devhub locks` | `devhub_lock list` | 已對齊 |
| 選取設定面板的路徑（env 檔、自備憑證檔、憑證目錄） | 設定面板 env 檔、憑證檔、私鑰檔與憑證目錄欄位旁的「選取…」 | `POST /api/tls/pick-file` | — | — | 排除：開的是 devhub 伺服器所在電腦的原生選檔對話框，只有人坐在那台電腦前才有意義；agent 與 CLI 直接用 `devhub tls apply --set cfEnvFile=…`（或 `duckdnsEnvFile=…`），`devhub tls show` 會印出目前路徑 |
| 選取專案內的路徑（資料夾或檔案） | 服務編輯器（工作目錄、envFile、copy、啟動前步驟、compose 檔、build context）與 worktree 初始化頁（copy、deps 目錄）欄位旁的「選取…」 | `POST /api/pick-path` | — | — | 排除：開的是 devhub 伺服器所在電腦的原生對話框，只有人坐在那台電腦前才有意義；起始於專案選定的 worktree（或主 checkout）根目錄，選到專案外會拒絕，結果依欄位語意轉成相對路徑；agent 與 CLI 直接寫路徑，用 `devhub service update --set cwd=…`、`devhub worktree-init set` 等 |
| 在檔案管理員顯示 token 檔、憑證檔或憑證目錄 | 設定面板 token 標籤、自備憑證檔與憑證目錄的路徑連結 | `POST /api/tls/reveal` | — | — | 排除：在使用者的桌面開 Finder／檔案總管只有介面用得到；路徑本身 agent 用 `devhub tls show` 即可取得 |
| 覆寫保留後繼續操作 | 被保留時的確認對話框 | —（start／restart／stop 的 `overrideClaim` 旗標） | — | — | 排除：`overrideClaim` 只有介面（actor ui）能用，agent 一律被拒是刻意的安全規則並有測試鎖定；agent 要動別人保留的服務，改用 `release --override --yes` 解除後再操作，並留下稽核 |
| 代理狀態 | 頁首 Proxy 膠囊 | `GET /api/state` | `devhub proxy status` | `devhub_proxy status` | 已對齊 |
| 重新綁定 443／80 | Proxy →「重新綁定」 | `POST /api/proxy/rebind` | `devhub proxy rebind` | `devhub_proxy rebind` | 已對齊 |
| 憑證續期 | 憑證 →「續期」 | `POST /api/proxy/renew` | `devhub proxy renew --yes` | `devhub_proxy renew`（需 confirm） | 已對齊 |
| 查看代理與憑證設定 | 設定面板 | `GET /api/tls` | `devhub tls show` | `devhub_tls show` | 已對齊 |
| 測試連線 | 設定面板「測試連線」（含「現在設定 A 紀錄」） | `POST /api/tls/test` | `devhub tls test`（`--set-ip --yes` 對應「現在設定 A 紀錄」） | `devhub_tls test`（`setIp` + `confirm`） | 已對齊 |
| 套用設定、寫入或清除 token | 設定面板「套用」「清除 token」 | `POST /api/tls/apply` | `devhub tls apply --yes` | `devhub_tls apply`（需 confirm；不含 token，使用者在介面輸入） | 已對齊 |
| 查看本機根 CA 路徑與信任指引 | 設定面板（憑證模式為本機 CA 時） | `GET /api/ca` | `devhub ca path`、`devhub ca trust` | `devhub_ca path`<br>`devhub_ca trust` | 已對齊 |
| Podman machine 狀態 | 頁首 Machine 膠囊 | `GET /api/state` | `devhub machine status` | `devhub_machine status` | 已對齊 |
| 啟動 Podman machine | Machine →「啟動」 | `POST /api/machine/start` | `devhub machine start` | `devhub_machine start` | 已對齊 |
| 停止 Podman machine | Machine →「停止」 | `POST /api/machine/stop` | `devhub machine stop --yes` | `devhub_machine stop`（需 confirm） | 已對齊 |
| devhub 伺服器資訊 | （無；供 CLI 辨識實例） | `GET /api/server` | `devhub server status` | `devhub_server status` | 已對齊 |
| 新版檢查狀態、更新內容與立即檢查 | 頁首版本標籤、「新版」膠囊（含各版更新內容）與「更多 → 檢查新版」 | `GET /api/update`、`POST /api/update/check` | `devhub plugin check` | `devhub_plugin check` | 排除：CLI 直接呼叫同一份 `refreshCheck`（共用快取檔），不需要伺服器在執行；API 只供頁面讀取背景檢查結果 |
| 列出各 agent 的 devhub plugin（已安裝的版本、有環境但未安裝的） | 新版膠囊 popover 與版本標籤 popover 的「Agent plugin」 | `GET /api/plugins` | `devhub plugin list` | `devhub_plugin list` | 已對齊 |
| 代為安裝 plugin（不自動核准權限） | 未安裝那一列的「安裝」（先確認，再看進度與下一步） | `POST /api/plugins/install` | `devhub plugin install <agent> --yes`（`--all` 裝所有偵測到但未安裝的） | `devhub_plugin install`（需 confirm） | 已對齊 |
| 核准 Orca plugin 要求的權限 | 安裝／更新結果頁的「核准並安裝」「核准並更新」 | `POST /api/plugins/approve` | — | — | 排除：核准權限只能由使用者看過後在介面決定，伺服器拒絕 CLI／MCP（帶 actor 的請求）並有測試鎖定 |
| 代為更新 plugin，完成後接著重啟 | 新版膠囊「更新並重啟」（先確認，再看進度與輸出摘要） | `POST /api/plugins/update` | `devhub plugin update --yes`（`--all` 更新所有落後的） | `devhub_plugin update`（需 confirm） | 已對齊 |
| 自動啟動開關 | 設定面板「自動啟動 devhub」 | `POST /api/server/autostart` | `devhub server autostart on` | `devhub_server autostart` | 排除：CLI 直接寫設定檔的 `server.autoStart`（與介面同一個欄位），伺服器沒在執行時也能改，所以不經這條 API |
| 啟動時恢復執行中的服務（重開機、被系統結束後） | 設定面板「啟動時恢復執行中的服務」；恢復進度與結果出現在通知 | `POST /api/server/settings` | `devhub server restore on` | `devhub_server restore` | 排除：CLI 直接寫設定檔的 `server.restoreOnBoot`（與介面同一個欄位），伺服器沒在執行時也能改；結果由 `GET /api/state` 的 `restore` 讀取 |
| 代理網域的管理入口開關 | 設定面板「允許經代理網域（/devhub/）開啟管理介面」 | `POST /api/server/settings` | `devhub server proxy-admin on` | `devhub_server proxy-admin` | 排除：CLI 直接寫設定檔的 `server.adminViaProxy`（與介面同一個欄位），伺服器沒在執行時也能改，所以不經這條 API |
| 啟動、停止 devhub 伺服器 | （無；介面本身依附伺服器） | — | `devhub server start`<br>`devhub server stop` | `devhub_server start`<br>`devhub_server stop` | CLI 專屬：不經管理 API，伺服器沒在執行時也能用 |
| 重啟 devhub 伺服器 | 頁首「需重啟伺服器」膠囊 →「立即重啟 devhub 伺服器」 | `POST /api/server/restart` | `devhub server restart` | `devhub_server restart`（需 confirm） | 排除：CLI 直接在本機停止並啟動，伺服器沒在執行時也能用，所以不經這條 API；API 只供介面使用，由伺服器另啟獨立程序執行同一個 `devhub server restart` |
| AI 建議：狀態、偵測到的 agent CLI 與授權 | 設定面板「AI 建議」 | `GET /api/ai` | `devhub ai status` | `devhub_ai status` | 已對齊 |
| AI 建議：開關、切換 agent、授權與撤銷 | 設定面板「AI 建議」（啟用或切換到未授權的 agent 時先顯示授權說明） | `POST /api/ai/settings` | `devhub ai enable`<br>`devhub ai disable`<br>`devhub ai revoke` | `devhub_ai enable`（需 confirm）<br>`devhub_ai disable`<br>`devhub_ai revoke` | 已對齊 |
| AI 建議：提問與取消 | 右下角 ✦ 對話面板（可追問）；服務列、組合卡、服務編輯器、組合編輯器、設定面板旁的行內 ✦ | `POST /api/ai/ask`、`POST /api/ai/cancel` | `devhub ai ask --yes`（`--history` 追問；Ctrl-C 取消） | `devhub_ai ask`（需 confirm；`history` 追問） | 已對齊 |
| 查看與設定 Claude Code 的 plugin 自動更新 | （無） | — | `devhub plugin autoupdate` | `devhub_plugin autoupdate`（`on`／`off` 只在使用者明說時） | CLI 專屬：直接改使用者的 Claude Code `settings.json`，不經管理 API |
| 管理 API 的選用 token | （無；設定面板只切換代理入口） | — | `devhub server token` | 排除：token 與登入網址會出現在輸出並進入對話紀錄；維持只在 CLI 操作 | CLI 專屬：直接改設定檔與 `admin.token`，不經管理 API |
| 設定檔路徑 | 頁面頂端的設定檔提示 | `GET /api/state` | `devhub config path` | `devhub_config path` | 已對齊 |
| 匯出目前設定（不含秘密） | （無） | `GET /api/config` | `devhub config export` | `devhub_config export` | 已對齊 |
| 展開／收合專案列、彈出面板、編輯器拖曳排序、深淺色 | 整個頁面 | — | — | — | 介面專屬：純畫面操作，沒有伺服器狀態；組合成員順序用 `stack update --members` |

## 排除與刻意的差異

- **清除 Log 畫面**、**覆寫保留後繼續操作**：見上表的理由。
- DNS token 以使用者在介面輸入為主；CLI 的 `--token-stdin`、`--token-file` 是使用者自己在終端機用的替代方式（agent 不代為執行），不接受命令列參數，也絕不輸出，為了不進 shell 歷史與程序清單。
- 需要 `--yes` 的操作：刪除服務與組合、憑證續期、套用 TLS 設定、停止 Podman machine、覆寫他人的保留。非互動模式沒有 `--yes` 一律拒絕（exit 8）；互動終端機會詢問。
- **MCP 刻意不提供**：
  - 寫入 token（`tls apply` 的 `--token-stdin`、`--token-file`、`--clear-token`，`server token` 全部）：token 與登入網址不能進對話紀錄；DNS token 由使用者在介面輸入，`server token` 維持 CLI 專屬。
  - `logs --follow`、`proxy logs --follow`：MCP 工具呼叫不能串流，改用 `since` 參數輪詢（記下上次最後一行的時間再查）。
  - `service show --reveal`：MCP 一律遮蔽 env 與秘密值（結果會進對話紀錄），維持現行規則。
  - `--file`（讀本機檔案）：改用 `json` 參數直接傳 JSON 物件；`server restart --force-older`（降版）只在 CLI。
- MCP 的 `--yes`：CLI 需要 `--yes` 的操作（刪除服務與組合、`proxy renew`、`tls apply`、`machine stop`、`release --override`）與 `--switch`、`server restart`，在 MCP 都改為必填 `confirm: true`，缺少時回錯誤（`needsConfirm: true`、`exitCode: 8`）、不呼叫 CLI；呼叫前必須先取得使用者明確同意。
