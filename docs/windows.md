---
title: "Windows"
---

[← 回 README](../README.md)｜[文件導覽](README.md)｜[English](en/windows.md)

# Windows

devhub 可在 Windows 10／11 原生執行，不需要 WSL。

> 目前在真實 Windows 上的驗證尚未完成：Windows 分支以 mock 測試（解析輸出、指令參數、路徑），行為細節請先小範圍試用並回報。逐步驗收與回報格式見 [windows-acceptance.md](windows-acceptance.md)。

目錄：[需求](#需求)・[安裝與啟動](#安裝與啟動)・[設定檔位置](#設定檔位置)・[repo 清單與 worktree 來源](#repo-清單與-worktree-來源)・[443 與 80 及防火牆](#443-與-80-及防火牆)・[hosts 檔](#hosts-檔)・[IIS 占用 443 與 80](#iis-占用-443-與-80)・[伺服器與 agent session 的關係](#伺服器與-agent-session-的關係)・[優雅停止的限制](#優雅停止的限制)・[已知差異](#已知差異)

## 需求

- Node.js：版本需求與其他平台相同，見 [getting-started.md](getting-started.md#需求)（經公司 proxy 連線需 22.21 以上或 24.5 以上，見 [https-proxy.md](https-proxy.md#公司-proxy)）。
- Git（`git` 要在 `PATH`；用 `repos` 取得 worktree 與讀取 remote 都靠它）。
- 選用：[Podman Desktop](https://podman-desktop.io/)（容器服務用；`podman machine` 走 WSL 後端，需先啟用 WSL2）。用 Docker 則設 `"containerEngine": "docker"`，見 [containers.md](containers.md)。
- 選用：Orca。沒有就用 `repos`（見下）。

## 安裝與啟動

PowerShell 或 cmd 皆可：

```powershell
git clone <repo-url> devhub
cd devhub
npm ci
node devhub.mjs
npm link        # 選用：安裝 devhub 指令（會產生 devhub.cmd，從 cmd／PowerShell 直接輸入 devhub）
```

開啟 `http://127.0.0.1:4999`。服務的 `cmd` 以 `cmd.exe /d /s /c` 執行，請寫成 cmd 語法（例如 `npm run dev`、`set PORT=3000 && node server.js`）。

## 只安裝 Claude 桌面 App 的機器

沒有另外安裝 Node.js 時，PATH 上不會有 `node`、`devhub`、`claude` 指令（Claude 桌面 App 內建的執行環境不在 PATH）。devhub 不假設它們存在：

- **伺服器自己的重啟**（管理介面的「立即重啟 devhub 伺服器」）一律用目前執行中的 node 的絕對路徑（`process.execPath`）與 plugin 目錄下 `bin\devhub.mjs` 的絕對路徑，並把 node 所在目錄補進 PATH。重啟失敗（例如缺少 npm 又需要安裝相依套件）時，介面會顯示原因（取自 `server.log`），並解除「重啟中」的鎖，可以再試；稽核紀錄也會留下 `server.restart` 失敗與原因。
- **安裝相依套件**：`PATH` 上找不到 `npm` 時，改用 node 旁隨附的 `npm-cli.js`；兩者都沒有就明確說明原因與替代做法（在有 npm 的電腦上於該目錄執行 `npm ci --omit=dev`）。
- **請 agent 操作 devhub**：優先用 MCP 工具（例如 `devhub_server {action: "restart", confirm: true}`）。要用 CLI 時，SessionStart 提示會印出可直接執行的絕對路徑寫法：`"<node.exe 的絕對路徑>" "<plugin 目錄>\bin\devhub.mjs" <指令>`（plugin 目錄通常在 `%USERPROFILE%\.claude\plugins\cache\devhub\devhub\<版本>`）。
- **更新 plugin**：沒有 `claude` 指令時，新版提示會改說「在 Claude App 內用 `/plugin` 介面更新 marketplace 與 plugin」，不再要求執行 `claude plugin ...`。

## 設定檔位置

`%APPDATA%\devhub\services.json`；憑證、稽核紀錄、claims、token 檔都在同一個目錄，可用 `DEVHUB_CONFIG` 覆寫。這個目錄與 token 檔會以 `icacls` 限制為只有目前使用者可讀；若失敗只顯示警告，不會中斷，請自行確認權限。路徑比對（worktree、`--here`）不分大小寫與磁碟代號大小寫。

## repo 清單與 worktree 來源

worktree 以 `git worktree list --porcelain` 取得，agent 呼叫時會自動探索所在的 repo；要長期、具名的清單，在設定檔加入各專案的主 checkout（或 `devhub repo add`）：

```jsonc
{
  "repos": {
    "my-app": "C:\\Users\\me\\code\\my-app",
    "my-api": "C:\\Users\\me\\code\\my-api"
  }
}
```

通則見 [getting-started.md](getting-started.md#repo-清單與-worktree-來源)。

## 443 與 80 及防火牆

Windows 一般使用者可以綁定 443／80，不需要系統管理員。devhub 在 Windows 只綁 `127.0.0.1`（不對區網開放），所以通常不會跳防火牆提示；若仍跳出，選「取消」或只允許私人網路皆可，因為沒有對外監聽。

## hosts 檔

自訂網域（如 DuckDNS 的 `<name>.duckdns.org`）解析到 `127.0.0.1` 可能被路由器、公司 DNS 或安全軟體的 DNS rebinding 防護擋下。設定面板「測試連線」會先用公開 DNS 分辨原因，**只有「公開 DNS 已是 `127.0.0.1`、這台電腦持續解析不到，且不是本機 DNS 的負面快取」才需要改 hosts**（負面快取等它過期，或執行 `ipconfig /flushdns`）；公開 DNS 沒有 A 紀錄時，DuckDNS 由 devhub 自動設定，不用改 hosts。

Windows 的 hosts 檔在 `C:\Windows\System32\drivers\etc\hosts`，**必須以系統管理員身分**編輯（開始功能表搜尋「記事本」→ 右鍵「以系統管理員身分執行」→ 檔案 → 開啟，檔案類型選「所有檔案」），加一行 `127.0.0.1 <name>.duckdns.org` 後存檔；macOS／Linux 則是 `/etc/hosts`，用 `sudo` 編輯。改完不需重啟 devhub。

## IIS 占用 443 與 80

Windows 上常見的占用者是 `System`（PID 4，HTTP.sys）、`svchost` 與 IIS 的 `w3wp`。Proxy 膠囊會明確顯示原因與解法，devhub 不會自動停止 IIS，也不會接管這些系統程序。處理方式擇一：

1. 以系統管理員停止 IIS：`net stop w3svc`（要永久停用，到「服務」把 World Wide Web Publishing Service 改為手動或停用）。
2. 把 IIS 網站的繫結改到其他 port。
3. 用 `netsh http show servicestate` 與 `netsh http show urlacl` 查是誰註冊了該 port，再決定怎麼處理。

也可以改用 `DEVHUB_HTTPS_PORT`／`DEVHUB_HTTP_PORT` 避開。

## 伺服器與 agent session 的關係

Windows 的子程序預設留在父程序的 Job Object 內；agent 若以 kill-on-job-close 建立 Job，session 結束時 Job 內所有程序都會被結束。Node 的 `detached: true` 在 Windows 只設「不附著主控台、新程序群組」，是否脫離 Job 取決於 Job 是否允許 breakaway，不可靠。

所以 `devhub server start` 在 Windows 改用 WMI 建立伺服器：`powershell -NoProfile -EncodedCommand`（`Invoke-CimMethod -ClassName Win32_Process -MethodName Create`）。WMI 建立的程序父程序是 WmiPrvSE 服務，不在呼叫者的 Job 內。不選的方案：`Start-Process` 仍在同一個 Job；`schtasks` 要建立並清理工作且可能需要權限；`wmic` 已在新版 Windows 移除。

- WMI 建立的程序不繼承環境變數，所以命令列內以 `set` 傳入白名單（`PATH` 等系統變數與全部 `DEVHUB_*`），輸出以 `>>` 附加到 `server.log`。值含 `%`、`^`、`&` 等 cmd.exe 特殊字元時無法安全轉義。
- PowerShell 或 WMI 不可用、參數不安全時，退回一般 detached spawn（`server.log` 會記一行原因）；此時伺服器可能隨 agent 的 Job 一起結束。
- 驗收步驟見 [windows-acceptance.md](windows-acceptance.md#11-伺服器不隨-agent-session-結束server-start-的-job-object-脫離)。

## 優雅停止的限制

Windows 沒有 SIGTERM。devhub 停止服務時先對根程序執行 `taskkill /PID <pid> /T`（不加 `/F`，連子程序一起）；這只對有視窗的程式有效，**對沒有視窗的主控台程式（絕大多數 Node、.NET 服務）無法送達，也不會觸發它們的 Ctrl+C／SIGINT 清理流程**。devhub 偵測到優雅停止送不到時，會略過 `stopTimeoutSec` 的等待，直接 `taskkill /PID <pid> /T /F` 強制結束程序樹。因此：需要在結束前存檔、關閉連線的服務，在 Windows 上沒有可靠的優雅停止（不使用 `GenerateConsoleCtrlEvent`，因為服務與 devhub 不共用主控台）；「強制停止」按鈕則一律是 `/T /F`。容器的 `stop -t` 由引擎處理，不受影響。

## 已知差異

- **worktree 初始化的 `node_modules` 連結**用 junction（不需要開發者模式或系統管理員權限）；建立失敗時退回實際安裝。見 [configuration.md](configuration.md#worktree-初始化)。
- **外部指令的輸出編碼**：cmd.exe 與原生程式的錯誤訊息用系統的 OEM code page 輸出（繁中是 CP950），devhub 依 `chcp` 取得的 code page 解碼（支援 CP950／936／932／949 等）；合法的 UTF-8 輸出照原樣，不會被誤轉。指令不存在（例如沒裝 Orca）時，頁首與錯誤訊息改顯示 devhub 自己的多語系提示，不再顯示系統的原始訊息。

服務程序沒有獨立的程序群組，devhub 記錄根程序 pid 並以程序樹處理；若服務自行脫離程序樹（例如 `start` 另開視窗），停止時只能靠 port 監聽者補殺。`stopTimeoutSec` 在 Windows 只對「優雅停止成功送達」的情況有意義。

驗收清單見 [windows-acceptance.md](windows-acceptance.md)。
