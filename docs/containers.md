[← 回 README](../README.md)｜[文件導覽](README.md)

# Podman / Docker 容器

部分服務（例如 PostgreSQL）跑在容器裡時，可以和程序服務一起管理。全部透過引擎的 CLI 呼叫（`podman start`、`stop -t`、`kill`、`inspect`、`logs -f`、`compose -p … up -d`），指令一律用參數陣列、不經 shell，不引入任何依賴。

![新增容器服務](container-editor.png)

目錄：[設定](#設定)・[行為](#行為)・[限制](#限制)

## 設定

服務的 `kind` 為 `container` 或 `compose`，引擎預設 `podman`，改用 Docker 在頂層設 `"containerEngine": "docker"`。欄位（`container`、`project`、`composeFile`、`readyCmd`、`image`、`createArgs`）與範例見 [configuration.md](configuration.md#容器服務)。

## 行為

- **狀態**：以 `ps -a` 一次取得全部容器（2 秒快取）。容器 running 但 port、健康檢查或 `readyCmd` 還沒通過時顯示「啟動中」；compose 依成員彙總成 `n/m 執行中`（部分執行時按鈕為「啟動其餘」）。狀態欄以容器圖示標示，執行時間取容器的 `StartedAt`。
- **就緒**：有 port 就等 port；容器有 healthcheck 就等 healthy；設了 `readyCmd` 就等它成功；逾時沿用 `stackTimeoutSec`。
- **停止**：`stop -t <stopTimeoutSec>`，停止中顯示倒數，「強制停止」改用 `kill`。重啟＝停止再啟動。compose 只做 `up -d` 與 `stop`。
- **組合**：容器可以加入組合並依順序啟動；狀態推導、「全部重啟」與衝突保護都支援（容器沒有 worktree 之分，不比較 worktree）。
- **podman machine**：頁首的 Podman 膠囊顯示 machine 狀態，點開可啟動或停止；啟動容器時若 machine 沒在執行，會先自動 `podman machine start` 並等引擎就緒，失敗就中止並顯示原因。停止 machine 前會在頁面內確認，並列出會一併停止的容器。Linux 或 Docker 沒有 machine 概念時不顯示這些按鈕。
- **Log**：`podman logs -f --tail 200`（compose 為 `podman compose logs -f`）串接到 Log 停靠視窗；容器停止後串流會結束，重新開啟即可。
- **從現有容器匯入**：新增服務選「容器」後按「從現有容器匯入」，列出 `podman ps -a`，選一個就預填名稱、image 與 port。
- **CLI 與活動紀錄**：`devhub status／start／stop／restart／logs` 支援容器服務（status 多一欄類型，容器不顯示 worktree 與 pid）；容器操作與 machine 啟停（`machine.start`／`machine.stop`）都會寫進活動紀錄。
- **不會刪除**：devhub 不提供 `podman rm`、`compose down`，也不會動 volume，避免資料遺失；介面的「刪除」只移除設定。

## 限制

Docker 引擎不提供容器啟動時間，執行時間欄不顯示；compose 的一次性容器（執行完就結束的初始化工作）也算成員，會讓專案顯示為「部分執行」；`createArgs` 只在容器不存在時用於建立，之後要改請在引擎上自行處理。Windows 上的 `podman machine`（WSL 後端）見 [windows.md](windows.md)。
