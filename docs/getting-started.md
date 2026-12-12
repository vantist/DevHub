---
title: "安裝與首次設定"
---

[← 回 README](../README.md)｜[文件導覽](README.md)｜[English](en/getting-started.md)

# 安裝與首次設定

目錄：[需求](#需求)・[安裝與啟動](#安裝與啟動)・[用 server 指令管理](#用-server-指令管理)・[設定檔位置](#設定檔位置)・[repo 清單與 worktree 來源](#repo-清單與-worktree-來源)・[綁定 443 與 80](#綁定-443-與-80)

## 需求

| 項目 | 說明 |
|---|---|
| Node.js | 20 以上。經公司 proxy 對外連線（`HTTPS_PROXY`）需 **Node 22.21 以上（或 24.5 以上）**，見 [https-proxy.md](https-proxy.md#公司-proxy)。CLI 的 `--no-wait`、`--no-claim` 用到 `util.parseArgs` 的 `allowNegative`，需 Node 20.16 以上（或 22.4 以上） |
| 作業系統 | macOS、Linux（需要 `lsof`、`ps`、`sh`）；Windows 10／11 原生執行（不需 WSL，見 [windows.md](windows.md)）。Windows 用內建的 `netstat`、`tasklist`、`taskkill`、`icacls` |
| Orca CLI | **選用**。worktree 一律以 `git worktree list` 取得，沒有 Orca 也完整運作；有 Orca（`PATH` 中的 `orca`，或以 `ORCA_CLI_COMMAND` 指定）時以 `orca worktree list`、`orca repo list` 補上專案名稱。devhub 還不認得任何 repo 時，管理介面仍能開啟與編輯設定，頁首的「worktree 來源」膠囊轉橘點、點開說明原因與解法（另跳一張可關閉的通知卡），服務無法啟動（見[下方](#repo-清單與-worktree-來源)） |
| glab | 選用。用來向 GitLab 查專案顯示名稱；沒有或查詢失敗時退回 origin 路徑名 |
| 網域與 DNS 供應商 | 只在需要 HTTPS 代理時才要：沒有網域用免費的 DuckDNS，有網域（託管在 Cloudflare）用 Cloudflare；離線或公司網路擋外連才改用本機 CA，順序與比較見 [https-proxy.md](https-proxy.md#建議順序)。不設 `proxy.host` 就不啟用代理，其餘功能照常，`http://127.0.0.1:4999` 仍可使用 |

只有一個執行期依賴 `acme-client`，其餘皆為 Node 內建模組。

## 安裝與啟動

兩種路徑擇一。只是要使用 devhub 選 A；要改 devhub 本身的程式選 B。

### A. 安裝 plugin 後啟動（推薦，免 clone）

plugin 就是一份完整的 devhub（伺服器、CLI、skill）。最快的方式是 `npx @vantist/devhub install`：替 PATH 上找到的 Claude Code、Codex、Antigravity 執行官方的 plugin 安裝指令（`--dry-run` 只列出指令）；手動安裝與各指令見 [agents.md](agents.md#安裝成-agent-plugin)。用 Orca 的話也可以裝成 [Orca plugin](agents.md#orca-plugin)，從狀態列啟動。之後在任何目錄執行：

```sh
devhub server start      # 全域 devhub 不存在時，用 plugin 內的 CLI：node "<plugin 目錄>/bin/devhub.mjs" server start
```

`server start` 先把伺服器複製到設定目錄的 `runtime/<version>-<短雜湊>/`（見下節），再從複本背景啟動；plugin 目錄沒有 `node_modules` 時，會在複本內執行 `npm ci --omit=dev`（需要網路）。等管理 API 可以回應才回傳；已在執行就回報它的位置與版本，不會重複啟動。預設只能手動啟動；想在 agent session 開始時自動啟動見 [agents.md](agents.md#啟動伺服器與自動啟動)。

### B. clone 後直接執行（開發 devhub 本身）

```sh
git clone <repo-url> devhub
cd devhub
npm ci
node devhub.mjs
```

### 共通

- 管理介面：<http://127.0.0.1:4999>（只綁定本機）。
- 設定了 `proxy.host` 且 HTTPS 就緒時，也可從 `https://<your-domain>/devhub/` 進入。
- **備用入口**：443 綁定失敗（被占用、權限不足）或憑證申請失敗時，`http://127.0.0.1:4999` 仍可使用，頁首的 Proxy 膠囊會轉為「Proxy 異常」，點開看原因並可「重新綁定」。

## 用 server 指令管理

`devhub server` 管理「從這份 CLI 所在目錄啟動的伺服器」，同一台機器只會有一個實例（以管理 API port 與 `server.json` 判斷），Claude Code、Codex、Antigravity 各有一份 plugin 時也只跑一份。

| 指令 | 說明 |
|---|---|
| `devhub server start` | 背景啟動（detached），輸出寫入設定目錄的 `server.log`；已在執行就回報 sourceRoot、runtimeRoot 與 version。`--no-copy` 不建立複本，直接從這份目錄執行 |
| `devhub server status` | 是否執行、pid、sourceRoot（plugin／clone）、runtimeRoot（複本）、version、uptime；來源版本比執行中新、內容已變更或 CLI 換了目錄時提示 restart。未執行回 exit 4 |
| `devhub server restart` | 先停再用「這份」CLI 的目錄重新建立複本並啟動：核心有變更時才需要（更新提示與 `server status` 會明說；只改介面、CLI 的更新不必）；受管服務不受影響 |
| `devhub server stop` | 只停止 devhub 本身；它管理的服務與 devhub 程序分離，維持執行 |
| `devhub server autostart [on\|off]` | 開關 agent session 開始時自動啟動，預設 off |
| `devhub server restore [on\|off]` | 開關[啟動時恢復執行中的服務](usage.md#啟動時恢復服務)（重開機、被系統結束後），預設 off；不帶參數顯示恢復結果 |
| `devhub server token [on\|off\|regenerate\|url]` | 管理 API 的選用 token（預設 off）；`url` 印出網頁登入網址，見 [development.md](development.md#管理-api-token選用) |
| `devhub server proxy-admin [on\|off]` | 代理網域的 `/devhub/` 管理入口，預設 on；off 回 404，只能用 127.0.0.1 |

- 管理 API port 預設 4999，可用 `DEVHUB_URL` 指定（其他 port 與 443／80 用 `DEVHUB_PORT`、`DEVHUB_HTTPS_PORT`、`DEVHUB_HTTP_PORT`，見 [configuration.md](configuration.md#環境變數)）。
- 代理綁定 443／80 失敗時 `start` 會顯示原因，但管理 API 仍算啟動成功。
- 4999 被非 devhub 的程序占用時，`start`／`stop`／`status` 明確報錯（exit 6），不會停止那個程序。判斷以 `/api/server` 回 `devhub:true` 為準，逾時或連線錯誤會重試（總共約 3 秒）；仍無回應時，若監聽者的 pid 與 `server.json` 相符，或命令列執行 runtime／來源目錄下的 `devhub.mjs`，視為 devhub；都不成立才回 exit 7「無法確認（可能剛啟動）」，不會誤報為被占用。判斷不看 cwd。
- `stop` 只處理 `server.json` 記錄的那一份：從 clone 直接 `node devhub.mjs` 啟動的實例沒有記錄，`status` 會顯示「非 server 指令啟動」與 pid，`stop` 拒絕處理，請自行結束。
- plugin 目錄的狀態（`state.json`、Log）放設定目錄的 `state/`，plugin 換版後 `restart` 仍接得上已啟動的服務；clone 維持 `<clone>/.devhub/`。

### 伺服器不綁在 session 與 plugin 目錄上

- **不綁 session**：`server start` 以 detached 啟動（POSIX 為獨立 session），agent session 結束、終端機關閉都不會連帶停止伺服器；要停用 `devhub server stop`。Windows 的處理見 [windows.md](windows.md#伺服器與-agent-session-的關係)。
- **不綁 plugin／clone 目錄**：伺服器執行中仍會從自己的根目錄讀檔（`src/ui/index.html`、`src/ui/tokens.css`、前端 `.mjs`、icon，憑證更新時才載入 `acme-client`）。plugin 更新後舊版目錄會在 14 天後被 Claude Code 清掉，所以 `server start` 先複製到下列位置再啟動：

  | 平台 | 位置 |
  |---|---|
  | macOS／Linux | `~/.config/devhub/runtime/<version>-<短雜湊>/` |
  | Windows | `%APPDATA%\devhub\runtime\<version>-<短雜湊>\` |

  內容是根目錄的 `devhub.mjs`、`src/`、`config/`、`package.json`、`node_modules`；不含 test、docs、site、.git。雜湊相同就沿用、不重複複製；複製在暫存資料夾完成後才改名，不會啟動到半成品；舊複本只保留使用中與前一版。
- **核心有變更的 plugin 更新才要執行 `devhub server restart`**：執行中的伺服器仍是舊複本，`devhub server status` 與 session 開始時的提示會告訴你；只改介面、CLI 的更新不必重啟，詳見[更新要不要重啟](agents.md#更新要不要重啟)。
- **開發 devhub 本身**：在 clone 內直接 `node devhub.mjs` 不建立複本；用 `devhub server start --no-copy` 也是直接從該目錄執行。

## 設定檔位置

個人設定不放在 repo 內，預設是 `~/.config/devhub/services.json`（Windows 為 `%APPDATA%\devhub\services.json`），可用環境變數 `DEVHUB_CONFIG` 指定其他路徑。憑證、稽核紀錄、claims、token 檔與 server 指令的檔案都放在同一個目錄（`certs/`、`audit.jsonl`、`claims.json`、`cf.env`、`server.json`、`server.log`）。

首次啟動時若設定檔不存在，devhub 會把 repo 內的 `config/services.example.json` 複製過去（目錄 700、檔案 600；Windows 以 `icacls` 限制只有目前使用者可讀），並在介面頂端提示。你也可以先自己建立：

```sh
mkdir -p ~/.config/devhub
cp services.example.json ~/.config/devhub/services.json
```

之後所有修改（含介面上的編輯）都寫回這個檔案，以暫存檔加 rename 原子寫入。欄位說明見 [configuration.md](configuration.md)。

## repo 清單與 worktree 來源

worktree 一律以 `git worktree list --porcelain` 取得，Orca 只補名稱。devhub 從下列來源認得 repo，同一個路徑只列一次：

| 來源 | 說明 |
|---|---|
| 設定檔 `repos` | 長期、具名的 repo 清單（名稱 → 主 checkout 路徑）；名稱就是服務的 `repo` 欄位 |
| 自動探索 | agent 從某個 worktree 呼叫 devhub（`claim`、`start`、`status` 等）時，登記它所在的 repo（以資料夾名稱命名）；服務選過或正在執行的 worktree 也會以服務的 `repo` 名稱登記。只記在 devhub 的狀態目錄 |
| Orca（選用） | 提供專案名稱與它知道的 worktree；Claude Code、Codex 等以 git 開的 worktree 由 git 補上，Orca 封存的不顯示 |

```jsonc
{
  "repos": {
    "my-app": "~/code/my-app",
    "my-api": "~/code/my-api"
  }
}
```

把 repo 存進清單：管理介面右上「⋯」→「repo 清單」（自動探索的 repo 按「存進清單」，或輸入 repo 內任一目錄的路徑），或 `devhub repo add [路徑] [--name 名稱]`（MCP `devhub_repo add`）。`devhub repo list` 列出每個 repo 的來源，並標出目前目錄所在的 repo 是否已存進清單。

![repo 清單](repo-list.png)

git 結果依 `.git` 的變動（新增或移除 worktree、切換分支、刪除 worktree 目錄）快取，不會每次都跑 git；「重新整理 worktree」與 `devhub worktrees --refresh` 略過快取。新增 worktree 用 `git worktree add`，30 秒內自動出現。git 來源沒有 Orca 的「封存」概念，`git worktree prune` 之後才會消失。頁首的「worktree 來源」膠囊說明目前使用哪一種來源（綠點「worktree：git」不是錯誤；用 Orca 且一切正常時不顯示）。

devhub 還不認得任何 repo 時（沒有 Orca、沒有 `repos`，也還沒有 agent 呼叫過），膠囊轉橘點，點開看原因與解法；首次出現時另跳一張可關閉的通知卡（記在該瀏覽器，原因改變時再顯示）。Windows 的 cmd 找不到指令時（「不是內部或外部命令」等各語系訊息）一律當成找不到 `orca`，顯示 devhub 自己的多語系說明，不顯示 cmd 原文。

![worktree 來源膠囊與說明](worktree-source.png)

## 綁定 443 與 80

是否需要 sudo 只取決於作業系統，與憑證模式（DuckDNS、Cloudflare、本機 CA）無關：macOS、Windows 不需要，Linux 要做一次下列設定。憑證模式的比較見 [https-proxy.md](https-proxy.md#建議順序)。

**macOS**：允許一般使用者綁定「全部介面」的低號 port，但不能只綁 127.0.0.1。devhub 因此監聽全部介面，並在連線層拒絕非本機來源，不需要 sudo。

**Linux**：一般使用者通常不能綁 1024 以下的 port。擇一處理：`sudo setcap cap_net_bind_service=+ep $(which node)`（只授權這個 node，一次即可），或 `sudo sysctl net.ipv4.ip_unprivileged_port_start=80`（系統全域放寬，重開機後失效，要永久請寫進 `/etc/sysctl.d/`）；也可改用 `DEVHUB_HTTPS_PORT`／`DEVHUB_HTTP_PORT` 的高號 port，不需 sudo，但網址要帶 port（例如 `https://<your-domain>:8443/`）。綁定失敗時，介面的 Proxy 膠囊與 `devhub proxy status` 都會顯示這兩個做法。

**Windows**：見 [windows.md](windows.md)。
