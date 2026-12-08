---
title: "Windows 驗收清單"
---

[← 回 README](../README.md)｜[文件導覽](README.md)｜[English](en/windows-acceptance.md)

# Windows 驗收清單

devhub 的 Windows 支援目前只在 macOS 上以 mock 測試過，沒有在真實 Windows 驗證。請依序照做，每步回報「通過」或「失敗＋要附的資訊」。

回報時一律附：Windows 版本（`winver`）、系統語系、Node 版本（`node -v`）、Git 版本（`git --version`）、使用的 shell（cmd／PowerShell）、devhub commit（`git rev-parse --short HEAD`）。**不要貼 token、`cf.env` 內容或憑證私鑰。**

## 尚未在真實 Windows 驗證的項目

| 項目 | 風險 |
|---|---|
| `netstat -ano` 在各語系的輸出 | 解析靠「遠端位址 `:0`」而非狀態字樣，但欄位格式未在真機確認 |
| `tasklist /FI "PID eq n" /FO CSV /NH` | 程序名稱解析、PID 4 回傳 |
| `taskkill /PID n /T`（優雅）與 `/T /F`（強制）對 `npm`／`dotnet` 程序樹 | 能否清掉整棵樹、是否留下孫程序 |
| 優雅停止實際效果 | 預期對沒有視窗的主控台程式無效，要確認是否如預期略過等待 |
| `icacls` 限制設定目錄與 token 檔 | 權限結果、網域帳號的使用者名稱 |
| 綁 `127.0.0.1:443／80` | 與 HTTP.sys／IIS 並存時的行為、防火牆是否跳提示 |
| `cmd.exe /d /s /c` 執行服務 `cmd` | 引號、`&&`、`set VAR=…` 的處理 |
| `.cmd` shim（`orca`、`glab`、`devhub`） | 經 shell 執行與字元拒絕規則 |
| `podman machine`（WSL 後端） | 啟停、容器 Log 串流 |
| 路徑比對 | 磁碟代號與路徑大小寫（worktree、`--here`） |
| `server start` 以 WMI（`Invoke-CimMethod Win32_Process Create`）脫離 agent 的 Job Object | session 關閉後伺服器是否仍在；環境變數是否完整傳入（見步驟 11） |
| 執行期複本在長路徑下的複製與清理 | `%APPDATA%\devhub\runtime\…` 超過 260 字元、防毒軟體鎖檔時的改名 |
| `git worktree list --porcelain` 的 `C:/…` 路徑 | 轉成 `C:\…` 後與其他路徑比對一致 |

## 驗收步驟

### 1. 安裝

```powershell
git clone <repo-url> devhub
cd devhub
npm ci
node --test test/platform.test.mjs test/gitworktrees.test.mjs
```

- 預期：兩個檔案的測試全數通過。
- 說明：完整 `node --test test/` 的其他測試使用 `/bin/sh`、`lsof`，Windows 上預期會失敗，不需處理。
- 失敗時回報：失敗測試名稱與完整錯誤輸出。

### 2. 啟動與設定目錄權限

```powershell
node devhub.mjs
```

另開視窗：

```powershell
dir $env:APPDATA\devhub
icacls $env:APPDATA\devhub
```

- 預期：終端機印出 `http://127.0.0.1:4999`；`%APPDATA%\devhub\services.json` 已建立；`icacls` 輸出只有你的帳號（沒有 Users、Everyone、繼承項目）。瀏覽器開 `http://127.0.0.1:4999` 可看到管理介面。
- 失敗時回報：啟動輸出（特別是「警告：無法用 icacls…」）、`icacls` 完整輸出。

### 3. repos（沒有 Orca 時取得 worktree）

編輯 `%APPDATA%\devhub\services.json`，加入（路徑換成你的 repo，需有多個 worktree，可先 `git worktree add ..\my-app-feat -b feat`）：

```json
"repos": { "my-app": "C:\\Users\\me\\code\\my-app" }
```

頁首按「重新整理 worktree」。

- 預期：沒有裝 Orca 時，頁首「worktree 來源」膠囊顯示綠點「worktree：git」；worktree 切換選單含主 checkout 與其他 worktree 的分支名；路徑為 `C:\…` 寫法。
- 變化：把 `repos` 路徑改成不存在的資料夾，預期顯示該 repo 的錯誤、其他 repo 不受影響。
- 失敗時回報：頁首提示全文、`git worktree list --porcelain` 輸出、`curl http://127.0.0.1:4999/api/state` 中的 `worktreeSource`、`repoErrors`（可先刪除其他敏感欄位）。

### 4. 啟停一個服務

在介面新增服務：`repo` 選上一步的專案，`cwd` 填 `.`，`cmd` 填一個會監聽固定 port 的指令（例如 `npm run dev`，或 `node -e "require('http').createServer((q,r)=>r.end('ok')).listen(3999)"`），`port` 填對應 port。

1. 按「啟動」：預期 port 變為執行中，Log 有輸出。
2. 按「停止」：預期在數秒內變為已停止；用 `netstat -ano | findstr :3999` 確認 port 已釋放，工作管理員確認沒有殘留 node／cmd 程序。記下耗時。
3. 再啟動一次，按停止後在倒數期間按「強制停止」：預期立即結束。

- 預期（優雅停止）：沒有視窗的主控台程式收不到 `taskkill /T`，devhub 應略過 `stopTimeoutSec` 等待、直接強制結束，耗時遠小於 10 秒。
- 失敗時回報：耗時、是否有殘留程序（`tasklist | findstr node`）、devhub 終端機輸出、服務 Log。

### 5. 切 worktree

在步驟 4 的服務改選另一個 worktree，按「重啟」。

- 預期：同一個 port 從新目錄起來；Log 開頭的 `cwd=` 是新 worktree 路徑。
- 失敗時回報：Log 前 5 行、選取的路徑（注意大小寫與斜線方向）。

### 6. 接管外部占用者

手動在另一視窗執行 `node -e "require('http').createServer((q,r)=>r.end('x')).listen(3998)"`，並新增 port 3998 的服務。

- 預期：該列顯示「被占用」；按停止可接管並釋放 port。
- 失敗時回報：`netstat -ano | findstr :3998` 輸出與 `tasklist /FI "PID eq <pid>" /FO CSV /NH` 輸出。

### 7. 80／443 與 HTTPS

在設定檔設 `proxy.host` 與 DNS 供應商（見 [https-proxy.md](https-proxy.md)），重啟 devhub。

- 預期：Proxy 膠囊為「執行中」；瀏覽器開 `https://<host>/devhub/` 成功；全程沒有 Windows 防火牆提示（devhub 只綁 `127.0.0.1`）。
- 失敗時回報：Proxy 膠囊 popover 全文、`.devhub\proxy.log` 最後 20 行（先確認不含敏感資料）、是否跳防火牆提示。

### 8. IIS／HTTP.sys 占用（機器有 IIS 或 HTTP.sys 時）

- 預期：Proxy 膠囊顯示「被 Windows 系統服務占用」，內容含 `net stop w3svc`、`netsh http show servicestate`，且 devhub **沒有**停止 IIS。
- 失敗時回報：膠囊全文、`netstat -ano | findstr :443` 與 `netsh http show servicestate` 輸出。

### 9. 容器（有 Podman Desktop 與 WSL2 時）

新增一個 container 服務與一個 compose 服務（見 [containers.md](containers.md)）。

- 預期：頁首 Podman 膠囊顯示 machine 狀態；machine 停止時啟動容器會自動 `podman machine start`；容器啟停、Log 串流正常。
- 失敗時回報：`podman machine list`、`podman info` 摘要、頁首膠囊 popover 全文、devhub 終端機輸出。

### 10. CLI

```powershell
npm link
devhub status
devhub worktrees
cd C:\Users\me\code\my-app\src      # 專案內任一子目錄
devhub restart --here --reason "測 PR #60 的登入流程"
```

分別在 cmd 與 PowerShell 各跑一次；`--here` 另用不同大小寫的路徑試一次（例如 `cd c:\users\ME\code\MY-APP`）。

- 預期：`devhub` 指令可執行（npm 產生 `devhub.cmd`）；`status`、`worktrees` 輸出正常；`--here` 能對到所屬 worktree，與路徑大小寫、磁碟代號大小寫無關。
- 失敗時回報：指令與完整輸出、`where devhub`、`npm prefix -g`。

### 11. 伺服器不隨 agent session 結束（server start 的 Job Object 脫離）

Claude Code 在 Windows 可能把 session 的程序放進 Job Object（關閉時一併結束）。`server start` 因此優先用 WMI 建立伺服器程序（父程序不在該 Job 內），失敗才退回 detached spawn。

1. 先停掉其他 devhub：`devhub server stop`（或確認 4999 沒有程序：`netstat -ano | findstr :4999`）。
2. 在 Claude Code（已安裝 devhub plugin）的 session 內執行 `/devhub:start`，或請 agent 執行 `devhub server start --json`。
3. 看啟動方式與複本：

   ```powershell
   Get-Content $env:APPDATA\devhub\server.log -Tail 5
   devhub server status
   dir $env:APPDATA\devhub\runtime
   ```

   預期：`server.log` 的最後一段**沒有**「WMI 脫離啟動失敗，改用 detached spawn」；`status` 顯示 `sourceRoot`（plugin 目錄）與 `runtimeRoot`（`%APPDATA%\devhub\runtime\<version>-<雜湊>`），`runtime` 下只有一或兩個版本資料夾。
4. **完全關閉** Claude Code（結束整個視窗與程序，不是只開新對話），等 10 秒，再用新的 PowerShell 檢查：

   ```powershell
   devhub server status
   curl.exe -s -H "X-Devhub: 1" http://127.0.0.1:4999/api/server
   tasklist /FI "IMAGENAME eq node.exe"
   ```

   預期：伺服器仍在執行（`status` 為執行中、pid 與關閉前相同；`/api/server` 回 JSON，含 `sourceRoot`、`runtimeRoot`）。
5. 在伺服器管理的服務也試一次：啟動一個服務後重做步驟 4，預期服務仍在（服務由 devhub 啟動，與 session 的 Job 無關）。
6. 收尾：`devhub server stop`。

- 退回路徑：若步驟 3 的 log 出現「WMI 脫離啟動失敗…」，步驟 4 可能失敗（伺服器被一起結束）；請回報 log 該行的原因。
- 失敗時回報：`server.log` 最後 20 行、`devhub server status` 輸出、Claude Code 版本（`claude --version`）、步驟 4 之後 `tasklist` 輸出、`powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Select ProcessId,ParentProcessId,CommandLine"`（確認 node 的父程序不是 Claude Code）。
