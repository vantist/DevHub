---
title: "Podman / Docker 容器"
---

[← 回 README](../README.md)｜[文件導覽](README.md)｜[English](en/containers.md)

# Podman / Docker 容器

部分服務（例如 PostgreSQL）跑在容器裡時，可以和程序服務一起管理。全部透過引擎的 CLI 呼叫（`podman start`、`stop -t`、`kill`、`inspect`、`logs -f`、`compose -p … up -d`），指令一律用參數陣列、不經 shell，不引入任何依賴。

![新增容器服務：必要欄位在上，建置與容器參數收合在下方](container-editor.png)

目錄：[設定](#設定)・[由 Containerfile 建置](#由-containerfile-建置)・[行為](#行為)・[限制](#限制)

## 設定

服務的 `kind` 為 `container` 或 `compose`，引擎預設 `podman`，改用 Docker 在頂層設 `"containerEngine": "docker"`。欄位（`container`、`project`、`composeFile`、`readyCmd`、`image`、`createArgs`）與範例見 [configuration.md](configuration.md#容器服務)。

## 由 Containerfile 建置

服務設 `build` 就由 devhub 建置映像並建立容器；不設就維持上面「既有容器或 image」的模式。

```jsonc
"web": { "kind": "container", "container": "my-web", "repo": "my-app", "build": "./web", "port": 8080 }
```

- **最簡**：`"build": "./web"`。在 context 找 `Containerfile`，沒有再找 `Dockerfile`；路徑相對於所選 worktree，切換 worktree 就建置該 worktree 的內容。完整寫法與 `ports`、`environment`、`volumes` 見 [configuration.md](configuration.md#容器服務)。
- **何時建置**：啟動時算 context 內容加 `file`、`args`、`target` 的雜湊，與映像標籤 `devhub.build-hash` 比對；相同就略過，不同或映像不存在才建置。內容以檔案內容為準（不看修改時間），尊重 `<file>.dockerignore`、`.containerignore`、`.dockerignore`（建置檔本身一律納入），`.git` 不納入。context 超過 20000 個檔案或 1 GB 會直接報錯，請加 `.dockerignore`（例如排除 `node_modules`）。
- **重新建置**：服務列的「重新建置」或 `devhub rebuild <服務>`（`devhub start／restart --rebuild`）一律重建映像。服務執行中時，介面會問要不要重啟；加 `--restart` 才會停止舊容器、換成新映像的容器，否則只建置，下次啟動才換。
- **Log**：建置輸出寫進該服務的 Log 檔，建置中與建置失敗後 Log 面板顯示它；建置成功、容器執行後改顯示容器自己的 Log。失敗時服務不啟動，錯誤與 Log 說明原因；`restart` 與「重新建置並重啟」都是先建置，失敗時舊容器維持執行。
- **逾時與取消**：單次建置上限 20 分鐘。建置中按「停止」（`devhub stop`）會終止建置，該次啟動以「建置已取消」結束，不會建立容器。
- **容器的移除與重建**：devhub 建立的容器帶標籤 `devhub.managed`、`devhub.service`、`devhub.hash`（映像 id 與全部執行參數的雜湊）。啟動時發現容器已停止、但雜湊與目前不同（映像重建、`ports`／`environment`／`volumes`／`createArgs` 改了、或換了 worktree 的相對 volume），才 `rm` 這個容器再重建；不加 `-f`、不加 `-v`，volume 不動。**只處理這些有標籤、且屬於同一服務的容器**；同名的使用者容器（沒有標籤）一律拒絕並說明，絕不刪除。
- **引擎**：沿用 `containerEngine`（預設 podman，改 Docker 設 `"containerEngine": "docker"`），podman machine 沒在執行會先自動啟動。

## 行為

- **狀態**：以 `ps -a` 一次取得全部容器（2 秒快取）。容器 running 但 port、健康檢查或 `healthcheck`（含 `readyCmd`）還沒通過時顯示「啟動中」；compose 依成員彙總成 `n/m 執行中`（部分執行時按鈕為「啟動其餘」）。狀態欄以容器圖示標示，執行時間取容器的 `StartedAt`。
- **就緒**：有 port 就等 port；映像有 healthcheck 就等 healthy；設了 `healthcheck`（`exec` 在容器內執行、`http`／`tcp` 從主機連已發布的 port）就等它通過；逾時沿用 `stackTimeoutSec`。舊欄位 `readyCmd` 是 `healthcheck.exec` 的別名，行為與狀態語意見 [configuration.md](configuration.md#就緒模型)。
- **停止**：`stop -t <stopTimeoutSec>`，停止中顯示倒數，「強制停止」改用 `kill`。重啟＝停止再啟動。compose 只做 `up -d` 與 `stop`。
- **組合**：容器可以加入組合，並依 `dependsOn` 依賴圖啟動（沒有 `dependsOn` 的成員同時啟動）；狀態推導、「全部重啟」與衝突保護都支援（容器沒有 worktree 之分，不比較 worktree）。
- **podman machine**：頁首的 Podman 膠囊顯示 machine 狀態，點開可啟動或停止；啟動容器時若 machine 沒在執行，會先自動 `podman machine start` 並等引擎就緒，失敗就中止並顯示原因。停止 machine 前會在頁面內確認，並列出會一併停止的容器。Linux 或 Docker 沒有 machine 概念時不顯示這些按鈕。
- **Log**：`podman logs -f --tail 200`（compose 為 `podman compose logs -f`）串接到 Log 停靠視窗；容器停止後串流會結束，重新開啟即可。
- **從現有容器匯入**：新增服務選「容器」後按「從現有容器匯入」，列出 `podman ps -a`，選一個就預填名稱、image 與 port。
- **CLI 與活動紀錄**：`devhub status／start／stop／restart／logs` 支援容器服務（status 多一欄類型，容器不顯示 worktree 與 pid）；容器操作與 machine 啟停（`machine.start`／`machine.stop`）都會寫進活動紀錄。
- **不會刪除**：devhub 不會刪除你的容器與 volume，也不提供 `compose down`；唯一的例外是 [由 Containerfile 建置](#由-containerfile-建置)時，只移除 devhub 自己建立（帶 devhub 標籤）的過期容器。介面的「刪除」只移除設定，不會刪映像或容器。

## 容器引擎沒開時

啟動容器或 compose 服務時，devhub 會先把引擎叫起來：

| 引擎 | 作法 | 等待上限 |
|---|---|---|
| podman（macOS、Windows） | `podman machine start` | 3 分鐘 |
| Docker（macOS） | 開啟 Docker Desktop 或 OrbStack（依目前的 docker context） | 3 分鐘 |
| Docker（Windows） | `docker desktop start` | 3 分鐘 |
| Docker（Linux） | `systemctl --user start docker-desktop`；系統層的 dockerd 需要 sudo，請自行啟動 | 3 分鐘 |

開不起來或逾時，啟動失敗並說明是引擎的問題（`連不上容器引擎…`）。`DOCKER_HOST` 指向遠端（`tcp://`、`ssh://`）時不會開本機的應用程式。

## 限制

建置：不支援 `build` 的 `secrets`、`ssh`、`cache_from`、多平台等進階欄位（需要時自行建置後，改用 `image`）；停止服務不會自動移除容器（重建只發生在下次啟動）；組合重啟是先停再起，建置失敗時舊容器已停止；引擎只依 `containerEngine` 設定選擇，不會在 podman 不存在時自動改用 Docker；devhub 產生的映像不會自動清除，請自行 `podman image prune`。

Docker 引擎不提供容器啟動時間，執行時間欄不顯示；compose 的一次性容器（執行完就結束的初始化工作）也算成員，會讓專案顯示為「部分執行」；`createArgs` 只在容器不存在時用於建立，之後要改請在引擎上自行處理。Windows 上的 `podman machine`（WSL 後端）見 [windows.md](windows.md)。
