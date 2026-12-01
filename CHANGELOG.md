# 變更紀錄

## 0.15.1

**升級須知**：從 0.15.0 更新後**需要重啟 devhub 伺服器**（核心變更，`coreVersion` 15；受管服務不受影響、pid 不變）。**不會轉換設定檔與狀態檔**，已開啟的 agent session 不受影響。

- **修復 Windows 上外部指令錯誤訊息亂碼**：沒有安裝 Orca 時，頁首提示曾顯示 `'orca' ��…`——繁中 Windows 的 cmd 以 CP950（Big5）回報錯誤，卻被當成 UTF-8 解碼。外部指令（orca、git、podman、docker、glab 等）的輸出改為位元組後解碼：逐行判斷，合法 UTF-8 照原樣，其餘依 `chcp` 取得的系統 code page 解碼（CP950／936／932／949 等）；服務 Log 與容器 Log 串流也同樣處理（同一份 Log 可混有兩種編碼）。macOS、Linux 不受影響。
- **指令不存在時改顯示 devhub 自己的多語系提示**：找不到指令（`ENOENT`，或經 cmd.exe 的 exit 9009）時，頁首顯示「找不到 orca 指令，請確認已安裝並在 PATH 中，或設定環境變數 `ORCA_CLI_COMMAND`」（四語系），不再顯示系統原始訊息；狀態新增 `orcaMissing` 欄位。
- **沒有 worktree 可選時不再顯示空的下拉選單**：沒有 worktree 來源或該專案沒有 worktree 時，服務列、專案列（含「混合」）與組合編輯器改顯示「—」；有 worktree 時行為不變。
- 新增 Windows 解碼測試（以 Big5／Shift_JIS 位元組模擬）。
## 0.15.0

**升級須知**：從 0.14.0 更新後**需要重啟 devhub 伺服器**（核心變更，`coreVersion` 14；受管服務不受影響、pid 不變）。**不會轉換設定檔與狀態檔**，已開啟的 agent session 不受影響。

- **修復：設定面板輸入 DNS token 按「套用」後欄位被清空、標籤仍顯示「未設定」**：env 檔路徑欄位為空字串時，伺服器以「路徑不可空白」拒絕整個套用，token 因此沒有寫入，而前端重畫時又把 token 輸入框清掉。現在路徑欄位留空＝預設路徑（欄位下方明示預設值）；寫入 token 後會讀回確認，任何失敗（路徑不可寫、權限、讀不回）都回報含檔案路徑的明確錯誤，不再靜默；失敗時保留輸入的 token 方便重試；成功時輸入框清空（不回顯）、標籤改為「已設定」並顯示「token 已寫入」，面板留在原處。
- **env 檔路徑改為可選取**：欄位旁新增「選取…」，由執行 devhub 的那台電腦開原生選檔對話框（macOS、Windows、Linux 的 `zenity`／`kdialog`），只回傳路徑、不讀檔案內容；沒有桌面或缺程式時說明並退回手填。新 API `POST /api/tls/pick-file`。
- **已存位置可在檔案管理員顯示**：token 標籤與憑證目錄的路徑改為連結，點擊在 Finder／檔案總管中顯示該檔；只能開啟設定中的 env 檔與憑證目錄，不接受任意路徑。新 API `POST /api/tls/reveal`。兩個 API 都屬介面專屬（`docs/cli-parity.md` 標為排除）。
- **憑證目錄顯示與實際一致**：面板顯示實際使用的絕對路徑。新建的 Windows 設定檔不再寫死 `~/.config/devhub/certs`，預設與 token 檔同在 `%APPDATA%\devhub`；**既有設定不改動**（已有 `~/.config/devhub/certs` 的 Windows 使用者憑證位置不變）。
- **DuckDNS 專用項目標明**：「申請前把 A 紀錄設為 127.0.0.1」與「TXT 解析器」標題加上「DuckDNS 專用」。
- 介面文字四語系；README 以外的文件（`docs/https-proxy.md`、`docs/cli-parity.md`，中英）與設定面板截圖（繁中、英文兩套）同步更新。

## 0.14.0

**升級須知**：從 0.13.1 更新後**需要重啟 devhub 伺服器**（核心變更，`coreVersion` 13；受管服務不受影響、pid 不變）。**不會轉換設定檔與狀態檔**，已開啟的 agent session 不受影響。

- **管理介面支援繁體中文、英文、日文、韓文**：頁首新增語言選單（各語言以自己的名稱顯示），切換立即生效、不必重新整理，並設定 `<html lang>`。預設依瀏覽器語言（`navigator.languages`；任何中文歸繁體中文，都不認得時用英文），選擇記在瀏覽器的 `localStorage`（`devhub.lang`）。所有介面文字（按鈕、`title`／`aria-label`／`placeholder`、確認對話框、提示、空狀態、瀏覽器通知、相對時間、複數與日期格式）都抽到 `ui/i18n/{zh-TW,en,ja,ko}.mjs`，術語表見 `ui/i18n/GLOSSARY.md`。伺服器回給介面的錯誤訊息仍是繁體中文（CLI、MCP、API 輸出不變）；常見錯誤（找不到服務／專案／worktree、已在執行、port 被占用等）另帶穩定的 `code` 與 `params`，介面依語言翻譯，沒有 `code` 的訊息原樣顯示。設定檔與狀態檔不變。新增 `test/i18n-ui.test.mjs`：四個語系 key 與參數必須一致，並掃描介面程式碼不得殘留寫死的中文。

## 0.13.1

**升級須知**：只改給 agent 讀的說明文字，**不需重啟 devhub 伺服器**（核心未變，`coreVersion` 仍為 12）。已開啟的 agent session 重開後才會看到新的 skill、MCP 與提示。

- **給 agent 的說明改用英文並重寫**：`skills/devhub/SKILL.md`、MCP 各 tool 與參數的說明、`/devhub:*` 指令、SessionStart 提示與各 plugin manifest 的描述改為英文（agent 對英文指示較穩定）；CLI 的人類可讀訊息與使用者文件（README、`docs/`）不變。
- **skill 漸進式揭露**：`SKILL.md` 主檔從 128 行縮到 94 行，只留何時用、重啟測試與釋放的流程（附完成標準）、exit code 與對應動作、需使用者同意的操作與禁止事項；完整指令表、服務與組合設定、worktree 初始化、代理與憑證（含 DNS token 交接）、devhub 伺服器、MCP 對照與疑難排解拆到 `skills/devhub/references/`，主檔以一行說明何時讀哪份。
- **少問使用者**：明列只有「需使用者同意」表內的操作才要確認，其餘（含 `restart --here`、`claim`、`release`、讀 Log 與 `env`）agent 自行處理；CLI 與 MCP 二選一的規則（有 MCP 就用 MCP、不混用）寫在主檔最前面。
- MCP tool 說明精簡：每個 tool 一段摘要加 action 清單，共用規則（`confirm`、`here`／`cwd`）只寫在參數說明；參數說明一句話。行為、參數與 exit code 不變。

## 0.13.0

**升級須知**：從 0.12.1 更新後**需要重啟 devhub 伺服器**（核心變更，`coreVersion` 12；受管服務不受影響、pid 不變）。**不會轉換設定檔與狀態檔**，舊設定檔沒有新欄位照常運作。

- **組合與專案的「全部啟動／重啟／停止」改為依 `dependsOn` 依賴圖平行執行**：沒有依賴、或依賴已達條件（`service_started`／`service_healthy`）的成員同時啟動並各自等 port 就緒，不必等同層其他成員；停止與重啟的停止階段依反向依賴（下游先停）平行，重啟的啟動階段同樣依依賴圖。**行為變更**：成員之間沒有 `dependsOn` 就視為互不相干而同時啟動，不再依成員順序逐一等待；需要先後請寫 `dependsOn`，或把 `stackConcurrency` 設成 `1` 回到逐一執行。
- **失敗只擋下游**：某成員啟動失敗時，依賴它（直接或間接）的下游不啟動，job 的步驟標為 `blocked` 並附原因，不相關的成員照常完成；整體結果為失敗，`job.error`、CLI 與 MCP 的輸出列出失敗與被擋下的服務。CLI／MCP 的退出碼與輸出格式不變（步驟依依賴順序列出，新增 `blocked` 狀態）；稽核紀錄仍在整體結束時寫一次。重啟時停止失敗的成員及其上下游不啟動，其餘照常重啟；停止時單一失敗不中斷其餘。
- **新增設定 `stackConcurrency`**：同時進行的服務數上限，預設 4（未設或 `0`＝預設），避免一次起太多服務吃滿機器；設 `1` 即過去逐一執行的行為。見 [configuration.md](docs/configuration.md#欄位說明) 與 [usage.md](docs/usage.md#組合)。

## 0.12.1

**升級須知**：從 0.12.1 更新後**需要重啟 devhub 伺服器**（核心變更，`coreVersion` 11；受管服務不受影響、pid 不變）。**不會轉換設定檔與狀態檔**，API 向下相容（只新增欄位與選填的 `lang` 查詢參數）；已開啟的 agent session 重開後才會看到 MCP 與 CLI 的新說明。

- **頁首常駐版本標籤**：devhub 標題旁固定顯示執行中的版本（例如 `v0.12.1`），不必等到出現「新版」或「需重啟伺服器」膠囊才看得到。點開 popover 顯示執行中版本、已安裝版本（與執行中不同時，標示需重啟 devhub 伺服器）、核心版本，並連到該版的 GitHub Release 頁與更新紀錄。版本檢查停用（`DEVHUB_NO_UPDATE_CHECK=1`）時標籤照樣顯示，`GET /api/update` 的停用回應多了 `local`（執行中版本）與 `core`（核心版本）。
- **新版提示直接列出更新內容**：「新版」與「需重啟伺服器」膠囊的 popover 新增「更新內容」：從執行中版本到新版之間的每一版各一列（最新版預設展開），顯示版本、「需重啟」標示（該版升級須知要求重啟時）與各條更新的標題，可再展開「完整內文」；內容多時區塊內捲動，並附「完整更新紀錄」連結（官網更新紀錄頁）。已安裝的新版從本機已安裝版本目錄的 `CHANGELOG.md`／`CHANGELOG.en.md` 讀取；只偵測到遠端新版、尚未安裝時，由伺服器的背景版本檢查一併取得遠端 CHANGELOG（GitHub raw，失敗退回 git）並快取在 `update-check.json`，瀏覽器不連外。取不到更新紀錄只是不顯示這一區，不影響版本檢查與其他功能。語系依介面語系（目前介面為繁體中文）取中文或英文版。
- **CLI 與 MCP 也看得到更新內容**：`devhub plugin check`（MCP `devhub_plugin check`）有新版時列出各版標題摘要與完整更新紀錄連結，`--lang en`（MCP `lang`）取英文版；`--json` 的 `changes` 為各版 `{version, body, titles, restart}`（新到舊）。管理 API：`GET /api/update` 與 `POST /api/update/check` 回傳 `changes`，可加 `?lang=en`。
- **所有對話框的標題與按鈕列固定**：服務編輯器、組合編輯器、worktree 初始化、設定等對話框內容很多時，標題與底部按鈕（例如「帶入全部建議」「儲存 N 項變更」「關閉」）不再跟著內容捲走，只有中間內容區捲動；高度依視窗（含手機瀏覽器網址列）調整，按鈕列在窄寬度會換行。

## 0.12.0

**升級須知**：從 0.11.2 更新後**需要重啟 devhub 伺服器**（核心變更，`coreVersion` 10；受管服務不受影響、pid 不變）。**不會轉換設定檔與狀態檔**，已開啟的 agent session 不受影響。

- **管理介面可直接重啟 devhub 伺服器**：頁首「需重啟伺服器」膠囊的 popover 新增「立即重啟 devhub 伺服器」按鈕（只在需要重啟時出現）。按下先在頁內確認（只重啟 devhub 伺服器、受管服務不受影響、代理與介面中斷數秒），確認後呼叫新的管理 API `POST /api/server/restart`（與其他管理 API 同樣受本機來源與 token 保護）；伺服器另啟獨立程序執行與 `devhub server restart` 相同的流程，換成已安裝的最新版（Windows 走 WMI 建立程序，脫離 agent 的 Job Object）。頁面顯示「重啟中」並輪詢，新伺服器就緒後自動重新載入；逾時（90 秒）會提示執行 `devhub server status`，並查看 `server.log`（macOS／Linux 為 `~/.config/devhub/server.log`，Windows 為 `%APPDATA%\devhub\server.log`）。不是由 `devhub server` 指令啟動的實例（沒有 `server.json`）回 409，請自行停止後用 `devhub server start`。CLI 與 MCP 本來就有 `server restart`，對照見 [CLI 與介面功能對照](docs/cli-parity.md)。

## 0.11.2

**升級須知**：只改文案與 plugin 描述，**不需重啟 devhub 伺服器**。

- **重新說明定位**：首頁（中英）、README 與各 plugin 的描述改為「給 AI agent 驅動開發用的本機開發工具」，以 agent 的視角（MCP、CLI、skill 啟動／重啟、切換 worktree、保留與稽核）串起既有功能；入門頁補上「定時自動重啟」與「初始化後執行指令」的範例句；功能本身沒有變動。

## 0.11.1

**升級須知**：從 0.11.0 更新後**需要重啟 devhub 伺服器**（核心變更，`coreVersion` 9；受管服務不受影響、pid 不變），**不會轉換設定檔與狀態檔**。介面重新整理即可看到新標示；已開啟的 agent session 重開後才會看到 MCP 與 CLI 的新說明。

- **DNS 供應商 token 一律由使用者在介面輸入，agent 不經手，且介面與 agent 兩端都講清楚**：設定面板的 Cloudflare、DuckDNS token 欄位旁標示「只在這裡輸入；agent 不會也不應經手，請勿貼進對話」。MCP `devhub_tls` 的說明、`skills/devhub/SKILL.md`、[給 agent 使用](docs/agents.md#dns-供應商-token給-agent)（中英）與入門指南頁明寫：遇到需要 token 時請使用者到 `https://<代理網域>/devhub/`（沒有代理用 `http://127.0.0.1:4999`）→ 右上角「設定」→ 憑證 Let's Encrypt → DNS 供應商 → token 欄位輸入，不要請使用者把 token 貼進對話。
- **缺少或錯誤時的訊息帶輸入位置**：找不到 `CLOUDFLARE_API_TOKEN`／`DUCKDNS_TOKEN`、Cloudflare 回 401／403、DuckDNS 拒絕時，憑證申請、`tls test`、`proxy status` 的錯誤訊息都附上同一段指引（含介面網址），agent 可直接轉告使用者；`devhub tls show`（MCP `devhub_tls show`、`GET /api/tls` 的 `tokenGuide`）在 token 未設定時也附上。訊息仍不含 token。
- **釐清兩種 token**：CLI 的 `--token-stdin`／`--token-file`／`--clear-token` 保留（向下相容），文件與 `devhub tls --help` 說明那是給使用者自己在終端機使用的替代方式，agent 不代為執行、也不索取；管理 API token（`devhub server token`）是另一回事，CLI 專屬，不與 DNS token 混用說明。
- 更新 `docs/tls-panel.png`。修正 [HTTPS 反向代理](docs/https-proxy.md#設定面板) 與實際不符的「TLS 設定不開放給 CLI」。

## 0.11.0

**升級須知**：從 0.10.0 更新後**需要重啟 devhub 伺服器**（核心變更，`coreVersion` 8；受管服務不受影響、pid 不變）。設定檔的 `schemaVersion` 升為 5，**啟動時自動轉換**（先備份為 `.bak-<時間>`；只是新增選填欄位，資料不變），轉換後更舊的 devhub 會拒絕開啟該檔案。已開啟的 agent session 重開後才會看到 MCP 與 CLI 的新說明。

- **worktree 初始化可在複製與相依性之後執行指令（`run`）**：專案層（`worktreeInit.<專案>.run`，在 worktree 根目錄執行）與服務層（`services.<key>.worktreeInit.run`，在服務的 `cwd` 執行）新增選填的指令清單，處理複製不了的本機專用設定，例如被 git 追蹤、但主 checkout 有本機修改並以 `git update-index --skip-worktree` 隱藏的檔案（新 worktree 拿到的是 git 版本，前端因此白畫面）。合併規則與 `copy` 一致：專案層先、服務層後（服務依 key 排序）。每個 worktree 全部成功後才記錄、只跑一次，`worktree-init apply --force` 才重跑；主 checkout 不執行。指令用與 prestart 相同的 shell（Windows 為 `cmd.exe`），並提供環境變數 `DEVHUB_MAIN_CHECKOUT`、`DEVHUB_WORKTREE`、`DEVHUB_REPO`，服務層另有 `DEVHUB_SERVICE`、`DEVHUB_SERVICE_CWD`。任一指令非 0 結束（或單一指令超過 10 分鐘）即中止、服務不啟動，訊息與輸出寫進服務 Log 與稽核紀錄，下次啟動重試。與 prestart 的差別：`run` 每個 worktree 一次，prestart 每次啟動依 `when` 規則。例：`devhub service update web --set 'worktreeInit={"run":["cp \"$DEVHUB_MAIN_CHECKOUT/src/frontend/next.config.ts\" next.config.ts","git update-index --skip-worktree next.config.ts"]}'`。介面：「worktree 初始化」設定頁（專案層）與服務編輯器的 worktree 初始化區塊（服務層）都有 run 欄位，也顯示合併後生效的指令；CLI 的 `worktree-init show`／`apply` 顯示 run 結果；`GET /api/worktree-init` 的 `effective` 多了 `runs`，各 worktree 的 `init` 多了 `runAt`。規則見 [worktree 初始化](docs/configuration.md#worktree-初始化)。
## 0.10.0

**升級須知**：從 0.9.3 更新後**需要重啟 devhub 伺服器**（核心變更，`coreVersion` 7；受管服務不受影響、pid 不變）。設定檔的 `schemaVersion` 升為 4，**啟動時自動轉換**（先備份為 `.bak-<時間>`；只是新增選填欄位，資料不變），轉換後更舊的 devhub 會拒絕開啟該檔案。已開啟的 agent session 重開後才會看到 MCP 與 CLI 的新參數。

- **服務定時重啟**：服務新增選填欄位 `restartAt`（HH:MM 清單，例如 `["04:00", "13:30"]`，伺服器本機時間、每天重複），適合例如授權每日到期的開發伺服器。只重啟執行中的服務（停止中的不啟動），沿用手動重啟的流程（prestart 規則、`dependsOn`、容器預建置、busy 鎖）；被 agent 保留（claim）的服務略過並記錄、不補跑；devhub 沒在執行或電腦睡眠而錯過的時間不補跑（容許 2 分鐘延遲）。每次自動重啟與略過寫入活動紀錄（actor「系統」，動作 `schedule.restart`／`schedule.skip`）與程序服務的 Log；服務列顯示「下次重啟」，`/api/state` 與 `devhub status` 有 `nextRestartAt`。規則見 [定時重啟](docs/configuration.md#定時重啟)。
- **介面、CLI、MCP 都能設定**：服務編輯器新增「定時重啟」區塊；`devhub service restart-at <服務> [list|add|remove|set|clear] [HH:MM ...]` 與 MCP `devhub_service` 的 `restart-at`（`op`、`times`）可一次增刪多個時間，立即生效、只改這個欄位。對應管理 API：`PUT /api/services/:key/restart-at`。`skills/devhub/SKILL.md` 與 [給 agent 使用](docs/agents.md#定時重啟給-agent) 附 agent 用法範例。

## 0.9.3

**升級須知**：只改管理介面，**不需重啟 devhub 伺服器**，重新整理頁面即可。

- **服務表格的列高亮**：滑鼠移到組合列、組合內子服務列或單一服務列時，該列背景會微幅變色，方便辨識目前所在的列；鍵盤焦點在列內按鈕時也有同樣提示。觸控裝置不會黏住高亮。

## 0.9.2

**升級須知**：從 0.9.1 更新後**需要重啟 devhub 伺服器**（核心變更，`coreVersion` 6；受管服務不受影響、pid 不變），**不會轉換設定檔與狀態檔**。已儲存的專案層設定照常生效。

- **worktree 初始化的「帶入建議」改為優先寫進服務層**：只屬於單一服務 `cwd` 的設定檔（例如 `src/backend/Demo.Api/appsettings.Development.json`）與相依性目錄，建議改放該服務的服務層（樣式相對服務 `cwd`，例如 `appsettings.Development.json`；`deps` 為 `auto`），不再以 `/src/backend/...` 這種專案層路徑帶入專案層；專案層只放跨多個服務共用、或位於服務 `cwd` 之外（`envFile` 指到別處）的項目。設定頁的「帶入建議」會把服務層建議先放在各服務列（顯示「待儲存」），按「儲存」時與專案層一併寫入，服務列隨即顯示服務層已設定。專案層的相依性目錄也只放多個服務共用的，單一服務的相依性（cwd 或其上最近的 lockfile／專案檔目錄）改為服務層的 `deps: auto`。
- API／CLI／MCP：`suggest <專案>`／`--all` 的 `suggest` 多了 `serviceProposals`（服務 key → `{ copy, deps }`，用 `service update` 寫入，文字輸出直接列出指令）；`proposal`、`copy`、`deps` 改為只含專案層項目（單一服務的專案通常是空的）。`PUT /api/worktree-init` 可附選填的 `services`（服務 key → 服務層設定或 `null`），與專案層一次寫入。

## 0.9.1

**升級須知**：從 0.9.0 更新後**需要重啟 devhub 伺服器**（核心變更，`coreVersion` 5；受管服務不受影響、pid 不變）。設定檔的 `schemaVersion` 升為 3，**啟動時自動轉換**（先備份為 `.bak-<時間>`；只是新增選填欄位，資料不變），轉換後更舊的 devhub 會拒絕開啟該檔案。已開啟的 agent session 重開後才會看到 MCP 與 CLI 的新參數。

- **worktree 初始化的建議改為「依服務」**：只看有設定服務的專案（沒有服務的專案不列、不推敲），範圍是各服務的 `cwd` 這一層加上它宣告的 `envFile`，找被 git 忽略的設定檔；相依性取由 `cwd` 往上最近的 lockfile 目錄。不再掃整個 repo 的所有被忽略檔，候選大幅減少。單一服務用 `devhub worktree-init suggest --service <服務>`；`suggest <專案>`／`--all` 同樣改為依服務，結果多了 `services`，原有的 `copy`、`deps`、`proposal` 欄位照舊。對應 API：`GET /api/worktree-init/suggest?service=<key>`（或 `repo`＋`cwd`＋`envFile`，可用尚未儲存的值）。
- **服務層的 worktree 初始化設定**：程序服務新增選填的 `worktreeInit`（`{ copy, deps }`；`copy` 是相對該服務 `cwd` 的 gitignore 樣式，`/` 開頭＝worktree 根目錄；`deps` 為 `auto`／`install`／`none` 的單一策略，作用在該服務 `cwd` 所屬的相依性目錄），與專案層設定**合併**：`copy` 取聯集，`deps` 覆蓋同一目錄；只有服務層設定時也會啟用初始化。既有設定與行為不變。服務編輯器新增「worktree 初始化」區塊，可一鍵「帶入建議」。服務層用 `devhub service update <服務> --set 'worktreeInit={...}'` 寫入。規則見 [worktree 初始化](docs/configuration.md#worktree-初始化)。
- **worktree 初始化有獨立的設定頁**：頁首新增 worktree 初始化按鈕（原本在「更多」選單的一次性建議清單已改為這個頁面），每個專案一張卡片，可直接檢視與編輯專案層設定（複製清單、相依性策略）、看出哪些服務覆蓋了它與合併後實際生效的結果；「帶入建議」只是輔助，確認後才儲存。`GET /api/worktree-init` 的每個專案多了 `services`（含各服務的覆蓋與 `depDir`）與 `effective`（合併結果）。

## 0.9.0

**升級須知**：從 0.8.0 更新後**需要重啟 devhub 伺服器**（核心變更，`coreVersion` 4；受管服務不受影響、pid 不變）。設定檔與狀態檔的 `schemaVersion` 升為 2，**啟動時自動轉換**（先備份為 `.bak-<時間>`；只是新增選填欄位，資料不變），轉換後更舊的 devhub 會拒絕開啟這兩個檔案。已開啟的 agent session 重開後才會看到新的 MCP tool 與 CLI 指令。

- **新 worktree 自動初始化**：新增選填的頂層 `worktreeInit`（專案名稱 → `{ copy, deps }`）。第一次在某個 worktree 啟動該專案的服務時（接在 prestart 之前）自動做兩件事，冪等；主 checkout 不處理，沒設定的專案行為與過去完全相同。(1) **複製設定檔**：從主 checkout 複製「git 忽略且符合 gitignore 樣式」的檔案（`copy`，並一併讀取專案根目錄的 `.worktreeinclude`），目的地已存在不覆蓋、路徑不可逃出 worktree、Log 只記路徑不記內容；(2) **相依性**：npm、pnpm、yarn 的 `node_modules` 在 lockfile 與主 checkout 相同時連結過去（Windows 用 junction，不需開發者模式），不同時先移除連結再實際安裝（`npm ci --prefer-offline`、`pnpm install --frozen-lockfile`、`yarn install --frozen-lockfile`／`--immutable`）；每次啟動前都檢查，切換分支後自動轉換，絕不在連結狀態下安裝。每個目錄可設 `auto`、`install`（例如 Next.js／Turbopack 不接受 worktree 外的連結）或 `off`；dotnet、uv、go 預設只提示建議指令。見 [worktree 初始化](docs/configuration.md#worktree-初始化)。
- **`devhub worktree-init`（show、suggest、set、apply）與 MCP `devhub_worktree_init`**：`suggest --all` 對所有專案的主 checkout 一次產生建議（只列路徑，不讀檔案內容，有數量上限；挑出 `.env*`、`appsettings*.json`、`*.local` 等設定檔樣式，並依 lockfile 判斷相依性），已有設定的專案標示且不自動覆蓋；`set --all --file` 可直接接 `suggest --all --json` 的輸出，一次寫入多個專案；`apply` 對現有 worktree 手動重做。對應管理 API：`GET`／`PUT /api/worktree-init`、`POST /api/worktree-init/:repo/apply`。**管理介面**：「更多 → worktree 初始化」一次列出所有專案的建議（設定檔候選與相依性策略，只顯示路徑），已設定的專案標示且不覆蓋，勾選後一起套用。

## 0.8.0

**升級須知**：從 0.7.0 更新後**需要重啟 devhub 伺服器**（核心變更，`coreVersion` 3；受管服務不受影響、pid 不變），**不會轉換設定檔與狀態檔**。已開啟的 agent session 重開後才會載入新的 MCP 與 hook。Codex、Antigravity 要重新安裝（見 `docs/agents.md`）才會看到新增的自動註冊。

- **Codex、Antigravity 自動註冊 MCP server**：安裝 plugin 後不必再手動 `codex mcp add`／`agy mcp add`。實機驗證（Codex 0.172.0、Antigravity 1.5.16）：Codex 的舊格式（`.codex-plugin/plugin.json` 加 `.mcp.json`）不展開任何路徑變數，MCP server 會啟動失敗；新增 Codex 的 Agent Plugins 格式（根目錄 `plugin.json` 加 `mcp.json`，`${PLUGIN_ROOT}`，Codex 專屬設定放 `extensions.com.openai`），Antigravity 新增 `mcp_config.json`（`${PLUGIN_ROOT}`）。Codex 約 0.147.0 起支援新格式；`.codex-plugin/plugin.json` 保留給更舊的版本（只有 skill，MCP 需手動註冊），兩份內容由測試保證一致。注意：Codex 的新格式不載入 hook，Codex 仍沒有 SessionStart 提示；Codex 與 Antigravity 啟動 MCP server 時 cwd 是 plugin 目錄，用 `here` 要傳 `cwd` 參數。
- **Antigravity 的 SessionStart 提示**：新增根目錄 `hooks.json`，`scripts/session-hint.mjs --agy` 以 `injectSteps` JSON 輸出，行為與 Claude Code 相同（含 autoStart）。Claude Code 的輸出不變。
- **版本檢查涵蓋新檔**：測試與 `release.yml` 的 tag 檢查改為比對五份版本（含根目錄 `plugin.json`）。
- **新增 `SECURITY.md`**：說明用 GitHub 私下回報弱點（已啟用 private vulnerability reporting），只支援最新版。
- **修正 Windows 上重啟 devhub 伺服器後接管不到服務**：服務的 `cmd.exe` 外層程序原本與 devhub 共用主控台，devhub 被結束時 `cmd.exe` 跟著消失，只剩沒人記錄的子程序，重啟後該服務顯示「被占用」。現在以 detached 啟動，重啟後照常接管、pid 不變。
- **修正 Windows 上容器的相對 volume**：`./seed:/seed` 原本被 `path.join` 連容器側一起轉成反斜線（`...\seed:\seed`）；現在只轉 host 側，容器側與 `:ro` 等後綴原樣保留。
- **修正注入的平台與主機路徑混用**：以 POSIX 平台建立的 `createPlatform`，其 `~/.local/bin` 與預設設定檔路徑一律用 POSIX 分隔；版本檔偵測的 `source` 在 Windows 也以 `/` 顯示。
- **Windows CI 轉為必須通過**：測試改為跨平台（假外部指令用 `.cmd`、權限位元只在 POSIX 檢查、路徑比對用平台函式），無法在 Windows 提供的程序群組與 podman 測試明確略過並附理由。

## 0.7.0

**升級須知**：從 0.6.0 更新後**需要重啟 devhub 伺服器**（核心變更：新版檢查改用 `fetch` 讀 GitHub；受管服務不受影響、pid 不變），**不會轉換設定檔與狀態檔**（格式版本未變）。已開啟的 agent session 重開後 MCP 才會看到新參數。**發佈位置改變**：從 0.7.0 起只在 GitHub 發佈，舊的來源不再更新，**已安裝的使用者要自行遷移**（見下方「發佈改由 GitHub」）。

- **發佈改由 GitHub**：repo 搬到 <https://github.com/vantist/DevHub>（以整理過的歷史重新開始，commit hash 與舊的不同），舊的程式碼庫不再推送。安裝改用 `owner/repo` 簡寫：`claude plugin marketplace add vantist/DevHub`、`codex plugin marketplace add vantist/DevHub`、`agy plugin install https://github.com/vantist/DevHub`；`marketplace.json` 仍是同 repo 的相對路徑來源。**已從舊來源安裝的使用者**，0.6.x 的版本檢查連不到新版、不會提示，請執行：

```sh
# Claude Code（重開後套用）
claude plugin marketplace remove devhub
claude plugin marketplace add vantist/DevHub
claude plugin install devhub@devhub

# Codex
codex plugin marketplace remove devhub
codex plugin marketplace add vantist/DevHub
codex plugin add devhub@devhub

# Antigravity
agy plugin install https://github.com/vantist/DevHub
```

  設定檔、服務與稽核紀錄（`~/.config/devhub`）不受影響；開過 `autoUpdate` 的人遷移後再執行一次 `devhub plugin autoupdate on`，`settings.json` 裡殘留的舊來源會換成 `vantist/DevHub`（其餘設定保留）。0.7.0 起，`devhub plugin check` 與 SessionStart hook 發現 Claude Code 登記的 marketplace 來源不是 `vantist/DevHub`（本機目錄除外）時，會附上這組遷移指令，連不上遠端時也一樣。細節見 `docs/agents.md` 的「從舊來源遷移」。
- **新版檢查改用 GitHub raw**：`devhub plugin check`、SessionStart hook 與管理介面改以 `fetch` 讀 `raw.githubusercontent.com` 的 `.claude-plugin/plugin.json` 與 `package.json`（不需 git、不寫暫存庫，逾時 8 秒）；失敗（沒網路、被 proxy 擋）才退回原本的 git shallow fetch。`devhub plugin autoupdate on` 新增的 marketplace 項目來源改為 `{source: "github", repo: "vantist/DevHub"}`。
- **GitHub Actions**：`test.yml`（`npm test`，macOS、Linux、Windows，目前 LTS 的 Node；Windows 尚未通過，只顯示結果、不擋）、`pages.yml`（介紹首頁部署到 GitHub Pages）、`codeql.yml`（JavaScript 掃描）、`release.yml`（打 `vX.Y.Z` tag 時檢查版本一致、跑測試並以本檔該版段落建立 GitHub Release），加上 Dependabot（npm、github-actions，每週）。
- **介紹首頁改由 GitHub Pages 發佈**：自訂網域仍是 `devhub.vantist.dev`。移除 Cloudflare Workers 的 `npm run deploy:site` 與 wrangler 流程，改為 `npm run build:site`（展開 `site/` 並檢查敏感資訊，Pages workflow 共用）。
- **整理範例與文件**：範例、測試與文件改用中性名稱（`demoapi`、`web`），移除特定網路環境專用的說明。

- **保留（claim）可等待：`--wait-claim <時間>`**：被其他 session 保留時，`claim`、`start`／`stop`／`restart`（含 `--here` 自動保留）、`project`、`stack` 可等到持有者 release 或保留到期後取得並繼續；格式同 `--ttl`，上限 30 分鐘；逾時仍 exit 5，說明等了多久與持有者。輪詢（數秒＋抖動）、多個等待者誰先拿到不保證，取得由伺服器單一請求原子完成；等待期間不持有保留，Ctrl+C 不留殘餘。`--json` 多 `waitedMs`。MCP 參數 `waitClaim`（`devhub_claim`、`devhub_ops`、`devhub_project`、`devhub_stack`），上限 5 分鐘。選項不叫 `--wait`，因為它已是「等服務就緒」。不加時行為完全不變。MCP 呼叫被取消（`notifications/cancelled`）或 client 斷線（stdin 關閉）時立即中止等待，不執行原動作、不留下保留；呼叫總時限逾時同樣會中止。

## 0.6.0

**升級須知**：從 0.5.0 更新後**不需要重啟 devhub 伺服器**（核心檔案未變，`coreVersion` 維持 1），也**不會轉換設定檔與狀態檔**（格式版本未變）。已開啟的 agent session 重開後才會看到新的 MCP tool。**行為收緊**：MCP 舊的 `devhub_restart`、`devhub_start` 若用 `switch` 換 worktree，現在需要 `confirm: true`，缺少時回錯誤、不呼叫 CLI。

- **MCP server 功能與 CLI 一致，改為依類別分組**：原本 9 個 tool 只涵蓋常用操作；現在 13 個分組 tool 用 `action` 參數區分子操作，涵蓋 CLI 全部功能（`devhub_ops`、`devhub_observe`、`devhub_claim`、`devhub_project`、`devhub_stack`、`devhub_service`、`devhub_proxy`、`devhub_tls`、`devhub_ca`、`devhub_machine`、`devhub_server`、`devhub_config`、`devhub_plugin`）。需要 `--yes` 的操作（刪除服務與組合、`proxy renew`、`tls apply`、`machine stop`、`release` 的 `override`、`switch`、`server restart`）在 MCP 改為必填 `confirm: true`，缺少時回錯誤、不呼叫 CLI；唯讀分組標 `readOnlyHint`、含破壞性操作的標 `destructiveHint`。刻意不提供：寫入 token、`logs --follow`（改用 `since` 輪詢）、`service show --reveal`（MCP 一律遮蔽）。**向下相容**：舊 9 個 tool 名稱與參數照常運作（不再列在 `tools/list`），唯一收緊是用 `switch` 換 worktree 現在需要 `confirm: true`。`docs/cli-parity.md` 新增「MCP」欄，`test/cli-parity.test.mjs` 解析 `mcp.mjs` 強制每列指到存在的 tool 與 action。`docs/agents.md` 與 skill 改為「有 MCP 的 client 優先用 MCP、CLI 備援，同一個 agent 不要混用（actor 與 claim session 不同，需要時設 `DEVHUB_SESSION`）」。只改 MCP、文件與 skill，**不需重啟 devhub 伺服器**（下次 MCP server 程序啟動即套用；已開啟的 session 重開才會看到新 tool）。

- **修正「傳送測試通知」按了沒反應也沒提示**：失敗原因過去只寫進 console，使用者看不到。現在按下當下重新檢查權限，並在面板內顯示結果：被封鎖、非安全來源、瀏覽器拒絕建立（附錯誤）、瀏覽器未回報已顯示都有明確說明；macOS 系統通知被關、專注模式等瀏覽器偵測不到的情況附檢查清單。切回頁面時自動重新讀取權限。只改介面，不需重啟。

## 0.5.0

**升級須知**：從 0.4.0 更新後**需要重啟 devhub 伺服器**（核心變更；受管服務不受影響，pid 不變），且**啟動時會自動轉換設定檔與狀態檔**（轉換前備份成 `<檔名>.bak-<時間>`）。

- **更新免重啟，僅核心變更才需重啟**：管理介面由伺服器從已安裝的最新、核心相容的 plugin 版本目錄提供（`assets.mjs`），plugin 更新後頁面偵測到變化顯示「介面已更新」、重新整理即套用；CLI、MCP、hook、skill 本來就是新程序。每個版本在 `package.json` 宣告 `devhub.coreVersion`（核心檔案＝`devhub.mjs` 往下 import 的 `.mjs`），更新提示（頁首膠囊、`/api/update`、SessionStart hook、`devhub plugin check`、`server status`）分別說「不需重啟，重新整理即可」「需要重啟 devhub 伺服器（服務不受影響）」「需重啟伺服器」「介面已更新」；`scripts/core-hash.mjs --bump` 升核心版本，`test/release.test.mjs` 比對核心雜湊，忘了升就失敗。重啟 devhub 伺服器本來就不會停掉受管程序（獨立程序群組、pid 記在 `state.json`，新伺服器接管，實測 pid 不變、連線不中斷），文件補上說明與限制。**這次更新需要重啟**（核心變更）。
- **設定檔與狀態檔格式版本與 migration**：`services.json`、`state.json` 頂層加 `schemaVersion`（`migrate.mjs`）；舊格式載入時先備份成 `<檔名>.bak-<時間>` 再自動轉換（冪等），`rewriteHeaders`→`responseHeaders`、容器 `readyCmd`→`healthcheck.exec` 收進同一套 migration；比自己新的格式拒絕啟動與寫入並提示升級（CLI 改設定的指令同樣拒絕）。更新提示會註明「啟動時會自動轉換設定」。**這次更新會轉換設定檔與狀態檔**（備份後）。
- **管理 API 協定版本**：`/api/server` 回報 `coreVersion`、`apiVersion`、設定與狀態格式版本；CLI 送 `X-Devhub-Api`。新 CLI 遇到沒有某支 API 的舊伺服器會說明要 `devhub server restart`；舊 CLI（0.3.x、0.4.0）對新伺服器照常運作，之後若停止支援舊 CLI 會得到 426 與更新指引。
- **發版檢查清單與測試**：`docs/development.md` 新增「發布前相容與 migration 檢查清單」；新增舊版（0.3.2、0.4.0）設定與狀態 fixture 的載入測試，以及模擬兩個 plugin 版本目錄的端到端測試（只改介面不重啟、核心有變才提示重啟且受管程序 pid 不變、較新格式拒絕）。

- **介紹首頁與文件支援繁體中文與英文**：介紹首頁新增英文版 `/en/`（中英各自完整的靜態頁，頁首可切換語言），README 與 `docs/` 新增英文版（`README.en.md`、`docs/en/`），新增[術語表](docs/glossary.md)固定譯法；新增 `test/i18n.test.mjs` 檢查英文檔齊全、兩語系結構一致與用語殘留。變更紀錄當時只維護繁體中文（之後新增 `CHANGELOG.en.md`）。
- **管理 API token（選用）**：`devhub server token on|off|regenerate|url`（或設定 `server.requireToken: true`）。預設關閉，行為與過去相同；啟用後產生 0600 的 `admin.token`，CLI、MCP、plugin 自動讀檔帶 `X-Devhub-Token`，網頁用 `?token=` 首次登入換成 `HttpOnly; SameSite=Strict` cookie（經代理加 `Secure`、路徑限 `/devhub`）；可重新產生；缺 token 的錯誤訊息說明取得方式。
- **`server.adminViaProxy`**：預設 `true`；設 `false`（`devhub server proxy-admin off` 或設定面板勾選）時代理網域的 `/devhub/` 回 404，管理介面只能用 `http://127.0.0.1:4999`。
- **env 值預設遮蔽**：`GET /api/state` 與 `devhub service show` 的 `env`、`environment`、`build.args` 預設遮成 `***`，`--reveal`（API `?reveal=1`）顯示原值；存檔拒絕值為 `***` 的欄位並說明；介面編輯表單自動取原值；`service update --set` 自動以原值為底。
- **安全審查修正**：管理介面所有回應加上 `Content-Security-Policy`、`X-Frame-Options: DENY` 等標頭（防被嵌入後誘導點擊）；拒絕瀏覽器標示為跨站的非導覽請求（`Sec-Fetch-Site`）；路徑驗證擋掉 Windows 磁碟機與開頭反斜線；服務 key 不再誤認原型鏈上的名稱（`constructor` 等）；壞的百分比編碼回 400 而非 500；設定匯出與環境快照也遮蔽網址內的帳密（`postgres://u:***@host`）並擴充秘密欄位名稱（dsn、jwt、cookie…）；狀態與 Log 目錄 0700、檔案 0600；介面 `esc` 補上單引號。威脅模型與已知取捨見 [開發與維護](docs/development.md#安全模型)。
- **測試穩定性**：整合測試以條件等待取代固定 sleep 與 5 秒啟動上限，高負載下不再偶發失敗。

## 0.4.0

- **MCP server**：`devhub mcp` 讓 agent 直接查詢與操作服務（`devhub_status`、`devhub_env` 等）。
- **依賴與健康檢查**：`dependsOn`（`service_started`／`service_healthy`）、`healthcheck`（http／tcp／exec），組合依依賴順序啟動。
- **HTTPS 憑證**：新增 devhub 自簽的本機 CA（不需網域與 token）與自備憑證檔，與 Let's Encrypt 並列三選一。
- **反向代理進階**：子網域路由（`host`）、前綴改寫（`rewritePrefix`）、請求／回應標頭操作、Host 與 `X-Forwarded-*` 選項、上游逾時、瀏覽器端 HTTP/2、後端未啟動的說明頁；介面可編輯。
- **容器由 Containerfile／Dockerfile 建置**：`build` 欄位、依 context 內容雜湊判斷是否重建，建置輸出進 Log 面板，可逾時與取消。
- **就緒模型統一與可重現環境**：容器也能設 `healthcheck`；程序服務可設 `envFile` 與 `requires`（讀 `.nvmrc`、`global.json`、`.tool-versions`、`mise.toml`，僅警告）；`devhub env`、介面環境快照與 MCP `devhub_env`（敏感值遮蔽）。
- **編輯表單精簡**：服務編輯預設只顯示必要欄位，選填欄位依主題（環境、就緒與依賴、進階路由、啟動前、建置、容器參數、顯示）收成可展開區塊，標題旁顯示已設定數量，有值時自動展開；環境快照按按鈕才顯示。存檔內容不變。
- **管理介面新版提示**：背景檢查遠端版本，頁首顯示更新膠囊與依安裝方式的更新說明；`DEVHUB_NO_UPDATE_CHECK=1` 停用。
- **plugin 自動更新**：`devhub plugin autoupdate`／`check` 與 `/devhub:update`，SessionStart hook 提示新版。
- **修正：切換 worktree 後「全部重啟」**：組合卡片先選了新 worktree 再按「全部重啟」或「啟動其餘」，遇到成員正被其他組合使用時，衝突面板預設改為「切換到新 worktree 並重啟」，「保留目前 worktree」為次要選項，兩者差異寫在選項文字；按鈕依動作顯示「確定並重啟」。專案列的衝突面板同。
- **合併回應標頭欄位**：舊的 `rewriteHeaders`（子字串替換）併入 `responseHeaders`，值可為字串（設定）、`null`（移除）或 `[{from,to}]`（子字串替換）；舊設定檔不用改仍可運作，介面存檔後只留新欄位，介面只剩一處。

## 0.3.3

- **MCP server、plugin 自動更新、新版檢查**：`devhub mcp` 提供狀態與管理工具；plugin 自動更新與新版提示；管理介面檢查新版。（細節見 0.4.0 的同名項目，兩版合併發佈說明。）
- **服務依賴與健康檢查**：新增 `dependsOn` 與 `healthcheck`。
- **本機自簽 CA**：`tls.mode` 新增 `local-ca` 與 `custom`（自備憑證）。

## 0.3.2

此版是第一個有版號的版本，涵蓋先前未標版本的所有功能。

- **本機 dev server 啟動器**：服務矩陣、組合（stack）啟停、多 worktree 切換、管理介面與 Log 視窗。
- **內建 HTTPS 反向代理**：搭配 Let's Encrypt（Cloudflare、DuckDNS 的 DNS-01），取代 Caddy。
- **Podman／Docker 容器服務**：與程序服務共用啟停、狀態與組合流程。
- **`devhub` CLI 與 skill**：agent 可重啟與管理服務；加入 actor 標示、稽核紀錄與保留（claim）機制。
- **agent plugin**：Claude Code、Codex、Antigravity 以 repo 安裝 skill、CLI 與指令；新增 `devhub server` 指令，從 plugin 目錄啟動、停止與重啟伺服器；CLI 與介面功能對齊，並限制外部指令呼叫以免拖慢伺服器。
- **Windows 原生執行**：平台層集中處理作業系統差異，附 Windows 驗收清單。
- **共用設計系統與介紹首頁**：管理介面與首頁套用同一套設計 token。
