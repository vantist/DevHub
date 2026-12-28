# 變更紀錄

每版標題帶發布日期；每一條最後附上對應的 commit 連結。

## 0.45.0 — 2026-12-28

**需要重啟 devhub 伺服器**（服務不受影響，設定檔不需轉換）。

- **新增工作區鎖定**：鎖定依賴中的 worktree，避免被清理掉。可在管理介面、CLI（`devhub lock`／`unlock`／`locks`）與 MCP 操作；解除別人的鎖要先看原因，確認後才能覆寫。直接刪除資料夾或雙重 `--force` 移除仍擋不住。 ([`04e981b`](https://github.com/vantist/DevHub/commit/04e981b))
- **新增寫死路徑提醒**：服務設定或它呼叫的腳本指到未上鎖的工作區時建議鎖定，指到不存在的路徑時報錯。 ([`04e981b`](https://github.com/vantist/DevHub/commit/04e981b))

## 0.44.2 — 2026-12-26

**需要重啟 devhub 伺服器**（服務不受影響）。

- **修正 macOS 上找不到 podman**：從 GUI 程式啟動的 devhub 伺服器沒有完整的 PATH，以官方安裝程式安裝的 podman 會顯示「找不到 podman 指令」，開機恢復容器也會失敗。 ([`bd7dc6f`](https://github.com/vantist/DevHub/commit/bd7dc6f))

## 0.44.1 — 2026-12-24

**需要重啟 devhub 伺服器**（服務不受影響）。

- **修正 macOS 上重啟 devhub 後，執行中的服務可能被顯示為「被占用」**：剛啟動服務時偶爾記錯程序身分，重啟後就認不得自己啟動的服務。 (#96)

## 0.44.0 — 2026-12-19

**不需要重啟 devhub 伺服器**，重新整理管理介面即可。

- **服務表格改成兩行、三欄**：路徑與 port 併到名稱後面（第一行），分支放在名稱下方（第二行），表格只剩名稱、狀態、動作三欄，狀態與動作有更多空間。 (#90)
- **分支名稱前加上色條**：同名分支在服務表格、組合卡片與 worktree 切換選單裡是同一個顏色，一眼看出哪些服務在同一個分支；色條只是輔助，分支仍以文字完整顯示，超過六個分支時顏色會重複。 (#90)

## 0.43.1 — 2026-12-13

**需要重啟 devhub 伺服器**（服務不受影響）。

- **修正「身分未確認」的服務在停止時仍可能誤停別的程式**：devhub 啟動時身分驗證沒通過而被標成身分未確認的服務，普通停止遇到 port 空閒就直接返回，不再探測第二次（兩次探測之間剛好有別的程式開始監聽，會被當成服務送訊號）；port 被占用則拒絕並回 409。標記保留到你明確接管或服務正常啟動為止。 (#88)
- 停止被拒絕（身分未確認、系統程序占著 port）或服務正在處理其他操作（例如重啟中）時，不再清掉「重開機或 devhub 重啟後要恢復」的紀錄；只有真的停止了才清除。 (#88)

## 0.43.0 — 2026-12-13

**不需要重啟 devhub 伺服器**。Orca plugin 使用者更新後生效，不需要重新核准權限。

- **Orca 側欄可以直接啟動、停止、重啟服務與檢查 devhub 更新**：這幾個低風險動作按下去就執行，不必再開 agent session；進度與結果顯示在側欄最上面，失敗時列出原因。其他按鈕（改設定、保留、組合、Proxy、TLS 等）維持原樣：把指令填進 agent 輸入框，由你確認後送出。plugin 只接受這幾個動作與現有的服務名稱，稽核紀錄的操作者是 `orca-panel`。CLI 與 MCP 不受影響。 (#86)
- 新增 `--exact-key`（`start`／`stop`／`restart`）：服務參數一律當精確 key，不去除空白、不當 port／路徑／名稱，key 不存在就失敗；Orca 側欄用它，不會因為 key 帶空白、純數字或 port 改配而動到別的服務。一般用法不受影響。 (#86)

## 0.42.0 — 2026-12-12

**需要重啟 devhub 伺服器**（服務不受影響）。

- **啟動時恢復服務，不只重開機**：開啟「啟動時恢復執行中的服務」後，devhub 伺服器每次啟動都會把「沒被你或 agent 停止、程序卻已不在」的服務啟動回來。重開機、程式被系統因記憶體不足結束、devhub 被殺後重啟都適用；只重啟 devhub、服務都還在時不動作也不通知。設定仍是 `server.restoreOnBoot`，舊版開啟的設定照常有效。 (#85)
- 恢復失敗（含容器引擎起不來）的原因在通知與 `devhub server restore` 都看得到；失敗的服務留在清單，下次 devhub 啟動會再試。通知不再列出原本就在執行的服務。 (#85)

## 0.41.0 — 2026-12-11

**需要重啟 devhub 伺服器**（服務不受影響）。

- **Orca plugin 權限可以直接在管理介面核准**：安裝或更新停在「待核准」時，介面列出 Orca 要求的權限與來源，按「核准並安裝」（或「核准並更新」）就完成，不必再到終端機貼指令。plugin 內容在核准前改變時會重新列出權限。CLI 與 MCP 仍不能核准。 (#84)

## 0.40.0 — 2026-12-11

**需要重啟 devhub 伺服器**（服務不受影響）。

- **管理介面可以安裝 agent plugin**：偵測這台電腦的 Claude Code、Codex、Antigravity、Orca，有但還沒裝 devhub plugin 的顯示「未安裝」，確認後代為執行官方安裝指令；沒有該 agent 就不列出。Orca 的權限核准一律由你自己執行。 (#83)
- CLI 新增 `devhub plugin install`，MCP 的 `devhub_plugin` 新增 `install`；`plugin list` 一併列出未安裝的。 (#83)
- Orca plugin 更新要求新權限時，結果顯示「待核准」與下一步，不再只顯示失敗。 (#83)

## 0.39.0 — 2026-12-11

**不需要重啟 devhub 伺服器**。

- **Orca 側欄多三個分頁**：「Proxy」看網域、憑證到期、監聽狀態與路由；「活動」看通知時間軸與稽核紀錄，可請 agent 排查；「系統」看版本、自動啟動、重開機恢復、AI 建議、容器引擎、repo 與 worktree 初始化。按鈕一樣只把指令填進 agent 輸入框。 (#82)
- Proxy 的憑證或監聽出錯時，會列在側欄最上面的「要處理」。 (#82)

## 0.38.0 — 2026-12-11

**不需要重啟 devhub 伺服器**。Orca plugin 使用者更新時要再核准一次新權限，需要 Orca 1.4.276 以上。

- **Orca 側欄 panel**：「要處理」列出不健康或啟動失敗的服務與新版；「服務」「組合」分頁看狀態、port、網址、worktree、依賴、保留、環境變數（遮蔽）與 Log。語言與深淺色跟著 Orca。 (#81)
- **按鈕把指令交給 agent**：啟停、重啟、切 worktree、保留、改設定、查錯等按鈕只把指令填進目前 workspace 的 agent 輸入框，不會送出；沒有 agent 就開一個新的。 (#81)
- **Orca plugin 附 MCP**：Orca 啟動的 agent 直接有 devhub 工具。 (#81)

## 0.37.0 — 2026-12-11

**需要重啟 devhub 伺服器**，更新後執行 `devhub server restart`。

- **多一種安裝方式：Orca plugin**：`orca plugin install vantist/DevHub`（需 Orca 1.4.248 以上）。Orca 狀態列顯示 devhub 是否在執行，按一下啟動並在 Orca 瀏覽器分頁開管理介面；命令面板可啟動、停止、重新啟動，`autoStart` 設定照樣有效。Claude Code、Codex、Antigravity 的 plugin 不受影響。 (#80)
- **版本與更新清單認得 Orca**：裝了 Orca plugin 時會列出它的版本，也能代為執行 `orca plugin update`。 (#80)
- **一鍵安裝器支援 Orca**：`npx @vantist/devhub install --orca`；沒加 `--orca` 時行為不變。 (#80)

## 0.36.0 — 2026-12-11

**需要重啟 devhub 伺服器**，更新後執行 `devhub server restart`。狀態檔會自動轉換（先備份）。

- **重開機後恢復上次執行中的服務（選用，預設關閉）**：在「設定」勾選，或 `devhub server restore on`。電腦重開機後 devhub 第一次啟動時，用原本的 worktree、依依賴順序啟動上次執行中的服務；你停止過的不恢復，失敗的會在通知說明原因。devhub 本身仍不會開機自動啟動。 (#79)
- **Docker 沒開時自動啟動**：啟動容器時開啟 Docker Desktop 或 OrbStack 並最多等 3 分鐘（podman machine 原本就會自動啟動）。 (#79)
- **修正容器引擎連不上時的錯誤訊息**：過去可能誤報「容器不存在」，現在會說明是引擎連不上。 (#79)
- **修正重開機後服務可能被誤判為執行中**：開機前的程序紀錄不再沿用，避免編號被其他程式重用時顯示錯誤狀態，甚至在按「停止」時停到別的程式。 (#79)

## 0.35.0 — 2026-12-09

**不需要重啟 devhub 伺服器**（只改 CLI、MCP、SessionStart 提示、skill 與文件）；開著的 agent session 請重開，才會載入新的 skill 與 MCP 說明。

- **agent 更容易想到用 devhub**：skill 的觸發詞涵蓋 agent 自己動手的情境（`npm run dev`、`dotnet run`、`runserver`、「執行應用程式」「在瀏覽器測試」「localhost:<port>」「port 被占用／EADDRINUSE」「重啟後端」「看伺服器 Log」）。MCP server 在 `initialize` 回傳 `instructions`，沒有 SessionStart hook 的環境（Codex）也看得到「何時用 devhub」；`devhub_ops` 的第一句改為「取代自己啟動 dev server」。 (#78)
- **遇到 port 衝突不再殺程序或換 port**：skill 與疑難排解寫明先 `devhub status` 看是哪個服務、哪個 worktree 占著，再 `restart --here`；`--takeover`（會殺掉外部程序）列入「先問使用者」。伺服器輸出一律用 `devhub logs`，不自己 tail 檔案。 (#78)
- **`devhub status` 回報測試網址 `url`**：服務有 proxy 路徑且 proxy 在監聽時是 HTTPS 代理網址，agent 用它測試，CORS 與 Cookie 行為才與實際一致；沒有就是 `http://localhost:<port>/`。文字輸出多一欄 URL。 (#78)
- **前後端一起驗證用 `restart --here` 或組合**，相依順序自動處理；SessionStart 在 devhub 已安裝但沒在執行時，告訴 agent devhub 管理本機的開發伺服器、需要時先問使用者要不要啟動，不自行啟動 devhub 或自己的伺服器。 (#78)
- **新增 `devhub agents-hint [--here]`**：唯讀，印出可貼進專案 `AGENTS.md`／`CLAUDE.md` 的短說明（本專案的伺服器由 devhub 管理、怎麼用）；`--here` 且 devhub 在執行時列出該專案的服務 key。不寫任何檔案，agent 只在使用者同意時才寫入專案檔案。 (#78)

## 0.34.0 — 2026-12-09

**需要重啟 devhub 伺服器**，更新後執行 `devhub server restart`。

- **外觀選單：系統、淺色、深色**：頁首多了外觀按鈕，可選「系統」（預設，跟隨作業系統的淺色／深色設定，系統切換時頁面即時跟上）、「淺色」或「深色」。選擇記在這個瀏覽器，重新整理不會閃一下錯的主題；沒選過的人外觀與過去完全相同。通知中心、對話框、表單、捲軸與 Log 面板在兩種外觀下都看得清楚。 (#77)

## 0.33.0 — 2026-12-09

**需要重啟 devhub 伺服器**，更新後執行 `devhub server restart`。

- **通知中心**：頁首多了鈴鐺（含未讀數），點開在右側展開時間軸，依時間列出所有通知的內容、目標與來源（CLI、MCP、API、檔案、介面），可全部標為已讀或清除；歷史最多 100 則，只存在這個瀏覽器。 (#76)
- **提示不再互相覆蓋**：右上角同時最多疊 3 則，多的收成「還有 N 則」；每則各自倒數、滑鼠移入或焦點在上面時暫停、可個別關閉，錯誤留到你關閉。啟停、儲存、錯誤與介面外變更的提示都走同一個佇列。 (#76)

## 0.32.0 — 2026-12-09

**需要重啟 devhub 伺服器**，更新後執行 `devhub server restart`。

- **組合卡片的服務 chip 也能解除保留**：被保留的 chip 顯示「🔒 剩餘時間」，點兩次（第二次前顯示「再按一次解除保留」）即解除，與服務列共用同一套兩段式確認與解除 API。鎖頭移到服務名稱之後。 (#75)

## 0.31.0 — 2026-12-09

**需要重啟 devhub 伺服器**，更新後執行 `devhub server restart`。

- **開著的介面會跟上外部變更**：CLI、MCP、直接呼叫 API 或直接編輯設定檔的變更，約 3 秒內更新畫面（含開著的編輯器與設定面板，未儲存的輸入會保留），不必重新整理。 (#73)
- **看得到誰改了什麼**：右上角通知改了哪個項目與來源；自己在介面上的操作不通知。 (#73)

## 0.30.0 — 2026-12-08

**需要重啟 devhub 伺服器**，更新後執行 `devhub server restart`，並重開 agent session。

- **行為變更：保留一定要寫原因**：`claim` 與 `start`／`restart --here` 的自動保留沒帶 `--reason`（MCP `reason`）會被拒絕；自己寫的腳本請補上，或加 `--no-claim`。升級前沒有原因的保留照常顯示。 (#71)
- **看得到保留何時到期**：服務列、組合卡片的服務 chip、worktree 切換選單寫剩餘時間；服務列、組合卡片、worktree 切換選單與覆寫確認都顯示同一份完整說明（持有者、原因、到期時刻、解除方式）。 (#71)
- **修正 Proxy 與憑證說明框跑版**：網址不再從字中間斷開，到期日不再折行。 (#71)

## 0.29.0 — 2026-12-07

**需要重啟 devhub 伺服器**，更新後執行 `devhub server restart`。

- **只轉送的路由**：多個網域可共用同一個上游 port，狀態只探測上游。程序服務可省略 `path`，CLI 與 MCP 可移除欄位。 (#69)
- **跨服務網址**：程序服務可在 `env` 引用其他服務的對外網址，重啟程序後讀到新值。 (#69)

## 0.28.2 — 2026-12-07

**升級須知**：這版改了伺服器核心，更新 plugin 後**需要重啟 devhub 伺服器**（頁首「需重啟伺服器」→「立即重啟 devhub 伺服器」，或 `devhub server restart`）才會生效；受管服務與設定檔不受影響。

- **設定檔寫到一半時 devhub 不再當掉**：編輯器或其他程式改寫 `services.json` 的瞬間，背景的 repo 探索若剛好讀到不完整的 JSON，會讓整個 devhub 伺服器結束、進行中的請求連線被重置。現在只記錄錯誤，下次重抓 worktree 時再試。 (#67)

## 0.28.1 — 2026-12-07

**升級須知**：這版改了伺服器核心，更新 plugin 後**需要重啟 devhub 伺服器**（頁首「需重啟伺服器」→「立即重啟 devhub 伺服器」，或 `devhub server restart`）才會生效；受管服務與設定檔不受影響。

- **剝前綴的服務自動補結尾斜線**：服務設了 `stripPrefix` 或 `rewritePrefix` 時，瀏覽器開沒有結尾斜線的路徑（例如 `/storybook`）會 302 導向 `/storybook/`（保留 query、不快取），頁面的相對資源不再跑到網域根目錄而 404，不必再自己寫 `proxy.rules` 轉址。只影響瀏覽器的 GET／HEAD 頁面請求，API、curl、POST 與沒剝前綴的服務照舊；`proxy.rules` 有對應規則時以規則為準。見 [HTTPS 反向代理](docs/https-proxy.md)。 (#66)

## 0.28.0 — 2026-12-07

**升級須知**：這版改了伺服器核心，更新 plugin 後**需要重啟 devhub 伺服器**（頁首「需重啟伺服器」→「立即重啟 devhub 伺服器」，或 `devhub server restart`）才能使用新的路由欄位；沒寫這些欄位的設定行為完全不變，受管服務與設定檔不受影響。

- **其他網域（`proxy.domains`）**：主機名稱以外的網域可以各自持有憑證（依 SNI 選擇），只服務 `host` 等於該網域的服務，不同 FQDN 互不混到；管理介面、`/` 轉址與 `proxy.rules` 仍只在主網域。Let's Encrypt 模式每個網域各申請一張（二次確認、依序申請、一個失敗不影響其他），本機 CA 把網域加進 SAN，自備憑證會標出沒涵蓋的網域；移除網域時憑證檔保留。設定面板「其他網域」、`devhub tls apply --set 'domains=[...]'` 與 MCP `devhub_tls apply` 都能設定，見 [HTTPS 反向代理](docs/https-proxy.md)。 (#65)
- **額外 HTTPS port（`listen`）**：服務設了 `listen`，devhub 另在 `127.0.0.1:<listen>` 開一個 HTTPS listener，這個服務只在該 port 生效，同一個 port 的服務依 `path` 分流；改設定即時開關，不必重啟。port 被占用時只有它標示「port 被占用」，釋放後 `devhub proxy rebind` 重綁。 (#65)
- **上游位址（`upstreamHost`）**：可選 `127.0.0.1`（預設）、`::1` 或 `localhost`，後端只綁 `[::1]` 時也連得到，HTTP、WebSocket、健康檢查與「後端沒啟動」偵測都適用；其他位址一律拒絕。`listen` 與 `port` 同號時必須用 `::1`。`devhub service suggest` 讀到 `launchSettings.json` 綁 `[::1]` 時會自動預填。 (#65)
- **Proxy 狀態分「憑證」與「監聽」**：頁首 Proxy popover 每個網域一列顯示到期日或錯誤，每個 port 一個狀態點；`devhub proxy status` 與 MCP 回傳同樣的 `certs` 與 `listeners`。服務編輯器「進階路由」多了「listen port」與「上游位址」，`host` 不在其他網域清單時會提示；服務的「開啟」連到它的網域與 listen port。 (#65)
- **AI 建議認得新欄位**：AI 建議能提出 `listen`、`upstreamHost`，也能建議新增其他網域；套用時先寫網域（Let's Encrypt 模式照樣二次確認），網域沒套用成功就不寫服務。 (#65)

## 0.27.0 — 2026-12-05

**升級須知**：這版改了伺服器核心，更新 plugin 後**需要重啟 devhub 伺服器**（頁首「需重啟伺服器」→「立即重啟 devhub 伺服器」，或 `devhub server restart`）切換選單才看得到未提交變更與最後 commit 時間；沒重啟前新介面照常可用，只是少了這兩項。受管服務與設定檔不受影響。

- **worktree 一眼看完**：服務表格不再另佔 Worktree 欄，分支全名直接顯示在專案名稱下方（不截斷，太長就換行，主 checkout 另外標示）；多個服務的專案只在專案列顯示一次，容器等不需要 worktree 的服務不顯示分支。 (#63)
- **組合卡片依專案分段**：原本「一排狀態＋每個專案一個下拉」的兩份清單合成一份，每個專案一段，標題是專案名稱與分支，下面是該專案服務的狀態，標出佔用與 agent 保留；不需要 worktree 的服務放最後一段。「逐列覆寫」照舊在可展開的區塊。 (#63)
- **新的 worktree 切換選單**：點分支開啟，只列這個專案自己的 worktree，可搜尋，每項看得到分支全名、資料夾、有沒有未提交變更、是否被 agent 保留（含原因）與最後 commit 時間；選定後與原本的下拉相同。可用鍵盤操作，窄螢幕也能用。CLI 對應 `devhub worktrees --repo <名稱> --details`。 (#63)

## 0.26.0 — 2026-12-05

**升級須知**：這版改了伺服器核心，更新 plugin 後**需要重啟 devhub 伺服器**（頁首「需重啟伺服器」→「立即重啟 devhub 伺服器」，或 `devhub server restart`）才會記下原因；受管服務、設定檔與既有的保留不受影響。agent 要重開 session 才會讀到新的說明。

- **保留服務時寫明原因**：agent 保留服務時附上一句話，說明在做什麼、哪個 PR 或分支（例如「測 PR #60 的登入流程」）。CLI 用 `--reason`（`claim`、`claim renew`、`start`／`restart --here` 都可帶），MCP 的 `reason` 在保留時必填；舊版 agent 沒帶原因照樣可以保留，顯示「未提供原因」。原因最多 200 字，控制字元會被移除。 (#62)
- **看得到誰在做什麼**：服務列鎖頭下一行顯示保留原因，太長會截斷，滑過看全文；被保留擋下時的確認對話框也會顯示。其他 agent 被擋下時的訊息、`devhub claims`、`devhub status`（含唯讀 MCP）都會帶出持有者與原因，方便判斷要等多久或回報你。 (#62)

## 0.25.1 — 2026-12-05

**升級須知**：只改管理介面，**不需重啟 devhub 伺服器**，更新 plugin 後重新整理管理頁即可；受管服務與設定檔不受影響。

- **AI 建議改成 Enter 送出、Shift+Enter 換行**：對話面板與行內 ✦ 開啟的輸入框和一般聊天室一樣按 Enter 就送出，要換行改按 Shift+Enter；輸入法選字中按 Enter 只會確認選字，不會送出。內容空白或還在等回應時按 Enter 不會送出。原本的 Ctrl／⌘＋Enter 照樣可用，輸入框下方也加了提示。 (#61)

## 0.25.0 — 2026-12-05

**升級須知**：這版改了伺服器核心，更新 plugin 後要**重啟 devhub 伺服器**（頁首「需重啟伺服器」→「立即重啟 devhub 伺服器」，或 `devhub server restart`）才會生效；受管服務與設定檔不受影響。

- **AI 建議重新支援 Antigravity**：條件與 Claude Code、Codex 相同，只掛 devhub 的唯讀工具，你自己的 MCP、plugin 與 hook 一律不載入，也不能寫檔或執行指令；登入狀態直接沿用，不複製憑證。Antigravity 會用它的預設模型。偵測時會實測隔離是否成立，做不到的版本仍標「無法隔離 MCP」並拒絕使用。 (#60)

## 0.24.1 — 2026-12-05

**升級須知**：只改管理介面，**不需重啟 devhub 伺服器**，更新 plugin 後重新整理管理頁即可；受管服務與設定檔不受影響。

- **不能用的 agent 選不到，也不會等送出才報錯**：AI 建議的 agent 選單裡，未安裝、版本不支援或無法隔離 MCP 的 agent 改成灰色不能選，並標出原因。之前選過的 agent 現在不能用時，對話面板、行內 ✦ 與設定面板都會自動改選可用的（Claude Code 優先，其次 Codex）；可用與否依 devhub 的偵測結果，之後 agent 能用了就會自動變回可選。 (#59)
- **沒有可用的 agent 時直接說明**：輸入框與送出停用，並說明要安裝或更新 Claude Code 或 Codex、在終端機登入後再開一次面板。伺服器端照樣拒絕不能用的 agent。 (#59)

## 0.24.0 — 2026-12-04

**升級須知**：這版改了伺服器核心，更新 plugin 後要**重啟 devhub 伺服器**（頁首「需重啟伺服器」→「立即重啟 devhub 伺服器」，或 `devhub server restart`）才會生效；受管服務與設定檔不受影響。AI 建議的授權說明有變更，已啟用的人要在「設定 → AI 建議」**重新同意一次**。

- **AI 建議看得到實際狀態，但改不了任何東西**：agent 現在可以自己查服務狀態、port 被誰佔用、Log 尾端與遮蔽後的設定，回答更貼近現況；它只拿得到 devhub 的唯讀工具，其他 MCP 一律關閉，不能啟停服務或改設定。 (#58)
- **Antigravity 暫停用於 AI 建議**：它目前無法只開唯讀工具、關掉其他 MCP（包括 plugin 註冊的完整版 devhub），選單會標「無法隔離 MCP」；請改用 Claude Code 或 Codex。Codex 改成不讀 `config.toml` 執行，所以會用 Codex 預設的模型。 (#58)
- **MCP 新增唯讀模式**：`devhub mcp --read-only` 只提供讀取用的 tool 與 action，寫入、啟停、需要確認的操作都不會出現，呼叫也一律拒絕；一般的 `devhub mcp` 不變。 (#58)

## 0.23.0 — 2026-12-04

**升級須知**：這版改了伺服器核心，更新 plugin 後要**重啟 devhub 伺服器**（頁首「需重啟伺服器」→「立即重啟 devhub 伺服器」，或 `devhub server restart`）才能追問；受管服務與設定檔不受影響。AI 建議仍**預設關閉**。

- **AI 建議改成對話面板**：任何頁面右下角都有 ✦，點開就能問，也能接著追問（例如「那 port 要改成多少？」），前幾輪會一起送出。面板標題列可切換 agent；可拖曳、收合，窄螢幕改為全螢幕。對話存在這個瀏覽器，換頁或重新整理都還在，按 + 開新對話。 (#57)
- **在服務、組合旁直接問**：服務列、組合卡、服務與組合編輯器、設定面板旁多了 ✦，點了會自動附上該服務或組合（📎 標籤，可移除）。失敗的服務（健康檢查失敗、port 被佔用、最近一次啟動失敗）會醒目顯示「✦ 問 AI」並幫你填好問題，AI 也會看到它目前的狀態。 (#57)
- **建議逐項套用**：每項變更是一張差異卡，按「套用」並在卡片裡再確認一次才寫入，不要的按「略過」。還沒啟用時點 ✦ 會直接顯示啟用與授權說明。 (#57)
- **CLI 與 MCP 也能追問**：`devhub ai ask --history <檔案>`、MCP `devhub_ai ask` 的 `history` 帶入前幾輪；最多 6 輪、約 8000 字，秘密照樣遮蔽。 (#57)

## 0.22.0 — 2026-12-04

**升級須知**：這版改了伺服器核心，更新 plugin 後要**重啟 devhub 伺服器**（頁首「需重啟伺服器」→「立即重啟 devhub 伺服器」，或 `devhub server restart`）才會生效；受管服務不受影響。既有的 `repos` 設定照舊有效，用 Orca 的結果不變，只是多了 git 才看得到的 worktree。

- **沒有 Orca 也能完整使用**：worktree 改以 `git worktree list` 為準，Orca 只補專案名稱；Claude Code、Codex 等以 git 開的 worktree 也會出現在清單，Orca 封存的照舊不顯示。 (#56)
- **不必再手填 repos**：agent 從某個 repo 呼叫 devhub（`claim`、`start`、`status` 等）時會自動記下這個 repo，`--here` 直接可用；服務選過的 worktree 也能找回它所屬的 repo。 (#56)
- **repo 清單**：頁首「⋯」→「repo 清單」列出每個 repo 與來源，可把自動探索的 repo 存進清單、輸入路徑加入，或移除；CLI `devhub repo list|add|remove`、MCP `devhub_repo` 也能做到。agent 第一次在還沒存進清單的 repo 使用 devhub 時，會先問你要不要加入。 (#56)
- **少跑 git**：git 的結果依 `.git` 的變動快取，不再每次都重跑；「重新整理 worktree」與 `devhub worktrees --refresh` 會略過快取立即重抓。 (#56)

## 0.21.0 — 2026-12-04

**升級須知**：這版改了伺服器核心，更新 plugin 後要**重啟 devhub 伺服器**（頁首「需重啟伺服器」→「立即重啟 devhub 伺服器」，或 `devhub server restart`）後，「後端沒有回應」頁才會自動偵測；受管服務與設定檔不受影響。

- **在「後端沒有回應」頁一鍵啟動並回來**：按「開啟 devhub 啟動服務」，管理介面會直接問「要用這個 worktree 啟動 web 嗎？」（預設目前選的 worktree，可改選），確認後立即啟動，並馬上回到原本的網址（路徑與查詢字串都保留）。 (#55)
- **「後端沒有回應」頁自己等服務起來**：頁面會自動偵測服務狀態並顯示進度（等待啟動、建置中、啟動中），服務一可連線就自動轉過去，不必再手動重新整理。啟動失敗時顯示原因與「看 Log」連結，並停止偵測。偵測由代理自己回答，不會打到你的服務；間隔會逐步拉長、分頁在背景時放慢，15 分鐘後自動停止。 (#55)
- **在管理介面手動啟動也會帶你回去**：從錯誤頁來到管理介面後，就算取消詢問、改在服務列自己按啟動，服務一啟動也會自動回到原頁面；不想回去按「不要返回」。 (#55)
- **安全性不變**：確認與啟動都在管理介面完成，管理 API 的跨站防護、`server.adminViaProxy` 與 token 設定照舊；回去的網址只接受代理網域與服務的 host。啟動失敗的詳細原因只顯示給本機的瀏覽器。 (#55)

## 0.20.0 — 2026-12-04

**升級須知**：這版改了伺服器核心，更新 plugin 後要**重啟 devhub 伺服器**（頁首「需重啟伺服器」→「立即重啟 devhub 伺服器」，或 `devhub server restart`）才有 AI 建議。功能**預設關閉**，不啟用就和以前完全一樣；受管服務與設定檔不受影響。

- **AI 建議（預設關閉）**：在服務編輯器、組合編輯器或設定面板按「AI 建議」，用一句話問設定問題（例如「這個專案要怎麼加進 devhub」），devhub 會呼叫你電腦上的 Claude Code、Codex 或 Antigravity，回傳說明、步驟與建議的設定變更。預設用啟動 devhub 的那個 agent，可在面板切換；未安裝、版本太舊或未登入會直接告訴你要怎麼處理。 (#54)
- **你同意才會啟用**：在「設定 → AI 建議」第一次啟用（以及切換到另一個 agent）時，會先列出它會做什麼：在本機執行 agent CLI、可能讀取專案目錄與系統資訊、消耗該 agent 的用量、哪些資料會送出。同意後才啟用，授權存在設定檔，隨時可撤銷；未啟用或未授權時，伺服器的 API 也一律拒絕。 (#54)
- **只建議、不直接改**：每項建議以差異預覽呈現，勾選後按「套用」並再確認一次，才透過原本的儲存流程寫入（照常驗證）。agent 一律以唯讀、不可執行指令的模式執行，只會看到相關專案；送出的設定先遮蔽，env 值完全不送。 (#54)
- **可取消、有上限**：進行中會顯示經過時間，可隨時取消；一次只跑一個、每 10 分鐘最多 10 次、單次逾時 5 分鐘。管理 API 預設不需 token，啟用 AI 建議時建議執行 `devhub server token on`。 (#54)
- **CLI 與 MCP 也能用**：`devhub ai status|enable|disable|revoke|ask`，MCP 為 `devhub_ai`；啟用與提問都需要你明確同意（`--yes`／`confirm`）。 (#54)

## 0.19.2 — 2026-12-03

**升級須知**：這版改了伺服器核心，更新 plugin 後要**重啟 devhub 伺服器**（頁首「需重啟伺服器」→「立即重啟 devhub 伺服器」，或 `devhub server restart`）才會顯示佔用者與 agent 來源；受管服務不受影響。重啟前留下的紀錄沒有新資訊，照舊只顯示 actor。

- **看得出是誰在用服務**：服務列狀態下方原本只寫「agent · 14m 前」，現在寫成「Claude Code · feature/checkout · 14m 前」：哪個 agent（CLI 從環境自動辨識 Claude Code、Codex、Antigravity）、從哪個 worktree（顯示分支名）；保留（🔒）也一樣。滑過看 worktree 完整路徑、session 與保留時間。自動辨識不改變 session，升級前的保留照常有效。 (#52)
- **「佔用」列出佔用 port 的程序**：port 被 devhub 以外的程序佔用時，狀態下方顯示 pid、程序名稱與它的工作目錄所在的 worktree，不必再自己查是哪個程序（Windows 只顯示 pid 與名稱）。 (#52)
- **從服務列直接開啟網站**：服務在執行時，動作欄多了「開啟」，在新分頁開啟服務；有代理路徑且代理在監聽時開代理網址（HTTPS 優先），否則開 `http://localhost:<port>/`。 (#52)

## 0.19.1 — 2026-12-01

**升級須知**：只改管理介面，**不需重啟 devhub 伺服器**。更新 plugin 後重新整理管理頁，頁首就會出現「需重啟伺服器」與「立即重啟 devhub 伺服器」；若重新整理後仍看不到（例如執行中的伺服器版本較舊、核心不同），在終端機執行一次 `devhub server restart`，之後就能直接從介面重啟。受管服務、設定檔與已開啟的 agent session 不受影響。

- **已安裝新版就一定找得到重啟鈕**：plugin 已更新到最新版、但執行中的 devhub 伺服器還是舊版（例如執行 0.17.0、已安裝 0.19.0）時，以前因為兩版核心相同，頁首不會出現「需重啟伺服器」，版本標籤寫著「需重啟」卻沒有任何按鈕可按。現在只要已安裝的版本與執行中的不同，頁首就會出現「需重啟伺服器」，它與版本標籤的 popover 都有「立即重啟 devhub 伺服器」。 (#51)
- **在版本標籤也能更新其他 agent**：Codex、Antigravity 的 plugin 落後時，版本標籤的 popover 可直接勾選後按「更新並重啟」（不需重啟時為「更新所選」），更新完成後接著詢問是否重啟 devhub 伺服器。 (#51)

## 0.19.0 — 2026-12-01

**升級須知**：只新增 npm 安裝器與文件，**不需重啟 devhub 伺服器**。已安裝的 plugin 照常使用，不影響受管服務、設定檔與已開啟的 agent session。

- **一行指令安裝 devhub plugin**：執行 `npx @vantist/devhub install`，會在 PATH 上找 Claude Code（`claude`）、Codex（`codex`）、Antigravity（`agy`），替找到的每一個執行官方的 plugin 安裝指令；沒找到的略過並提示。可用 `--claude`、`--codex`、`--agy` 只裝指定的 agent，`--dry-run` 只列出會執行的指令。 (#50)
- **更新與移除也一樣**：`npx @vantist/devhub update`、`npx @vantist/devhub uninstall` 代跑各 agent 官方的更新、移除指令。安裝器不修改任何 agent 的設定檔、沒有相依套件與安裝腳本，版本與 plugin 同步發佈，並附 npm provenance 可驗證來源。 (#50)

## 0.18.1 — 2026-12-01

**升級須知**：只新增文件站並更新文件連結，**不需重啟 devhub 伺服器**。已開啟的管理介面重新整理頁面即可套用；不影響受管服務、設定檔與已開啟的 agent session。

- **新增文件站**：<https://devhub.vantist.dev/docs/> 提供繁體中文、English、日本語、한국어四種語言的文件，內容與 GitHub 上的 `docs/` 同一份，含全文搜尋、深色模式與各頁的「編輯此頁」連結；首頁導覽列新增「文件」入口。 (#49)
- **日文與韓文文件完整上線**：安裝、介面操作、設定檔參考、HTTPS 反向代理、給 agent 使用、CLI 對照、Windows、疑難排解等 12 份文件都有日文與韓文版，技術名詞、指令與程式碼維持原文；日、韓文頁面與英文頁面共用英文介面截圖。 (#49)
- **介面與首頁的文件連結改指文件站**：管理介面「沒有 worktree 來源」說明裡的文件連結，改開文件站中對應語言的頁面（日、韓文介面原本連到英文文件）；README、首頁與「跟 agent 說」頁的文件連結也一併改成文件站網址。 (#49)

## 0.18.0 — 2026-12-01

**升級須知**：只改給 agent 的引導、CLI、MCP 與 SessionStart 提示，**不需重啟 devhub 伺服器**。已開啟的 agent session 重開後才會看到新提示與新說明。

- **agent 預設切換 worktree，不再另開 port**：skill、MCP 說明與 CLI 說明明講 devhub 管理的是你本機的伺服器，每個服務只有一份。服務已在別的 worktree（或主 checkout）執行時，`devhub status` 會顯示在哪裡；agent 要在自己的 worktree 驗證，就用 `devhub restart --here` 把服務切過來，測完 `release` 讓別人能切回去，不會再手動起第二份伺服器或換 port。服務被其他 session 保留或正被組合用在另一個 worktree 時，agent 仍然停下回報，不搶、不強制切換。 (#47)
- **session 開始時提示本專案由 devhub 管理**：devhub 在執行、而目前目錄所屬的專案有服務時，提示列出各服務的 key、port 與目前在哪個 worktree 執行，並叫 agent 測試前用 `devhub restart --here`。devhub 沒在執行或查不到時不加任何內容。Claude Code 與 Antigravity 都有。 (#47)
- **新增 `devhub service suggest`：偵測尚未加入 devhub 的專案**：唯讀，掃描目前專案並列出每個候選服務的預填設定（key、cwd、cmd、port、路徑、健康檢查、envFile、相依性安裝步驟）、推敲依據與信心，不寫入任何設定。涵蓋 Node（Vite、Next、Nuxt、Astro、SvelteKit、Angular、Express 等，含 `.env` 的 `PORT`）、.NET（`launchSettings.json`）、Python（Django、FastAPI、Flask）、compose 檔與 Procfile。MCP 為 `devhub_service` 的 `suggest`。 (#47)
- **session 開始時建議加入尚未登記的 Web 專案**：專案是 git repo、devhub 在執行、沒有任何服務且看起來像 Web 專案時，提示 agent 在需要啟動伺服器驗證時先跑 `service suggest`，把預填設定給你看並詢問是否加入；你確認後才會 `service add`，未經確認不會新增。 (#47)
## 0.17.0 — 2026-12-01

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）；管理頁會顯示「需要重啟」，按「立即重啟」即可。不會轉換設定檔，已開啟的 agent session 不受影響。

- **原始碼目錄整理，行為不變**：根目錄原本散落的 40 多個 `.mjs` 改按用途收進 `src/server/`、`src/cli/`、`src/shared/`、`src/ui/`，`services.example.json` 移到 `config/`。這次沒有任何功能變更，只是搬位置，所以需要重啟一次。 (#45)
- **從 clone 執行的方式不變**：根目錄仍保留 `devhub.mjs`，`node devhub.mjs`、`npm start`、`npm link` 的 `devhub` 指令、各 agent 的 plugin／MCP／SessionStart hook 設定都照舊可用，不需要改任何指令或文件。 (#45)
- **舊版伺服器更新時不會壞**：還在跑舊結構的 devhub 伺服器繼續使用自己的執行複本，不受影響，重啟後才換成新結構。 (#45)

## 0.16.1 — 2026-12-01

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。不會轉換設定檔，已開啟的 agent session 不受影響。

- **「新版 x.y.z」膠囊新增「更新並重啟」**：popover 列出這台電腦各 agent 已安裝的 devhub（Claude Code、Codex、Antigravity，從 git clone 執行時含該 clone）與版本，標出「伺服器使用中」的那一個與「落後」的（例如還停在舊版的 Antigravity 現在看得到）。勾選後按「更新並重啟」，頁內確認會執行哪些指令，再顯示每個步驟的進度與輸出摘要；伺服器使用中的來源更新完成、新版就緒後，直接接上「立即重啟 devhub 伺服器」確認。 (#44)
- **代為執行的是各 agent 官方的更新指令**：Claude Code 與 Codex 的 plugin 更新、Antigravity 重新安裝、git clone 的 `git pull --ff-only`；不修改任何 agent 的設定檔、不提權，只更新你勾選的。只裝 Claude App、沒有 `claude` 指令時改為提示在 App 內用 `/plugin` 更新。任何一步失敗都會顯示原因與手動步驟，其他 agent 不受影響，也不會卡住；操作寫入稽核紀錄。 (#44)
- **CLI 與 MCP 同步提供**：`devhub plugin list` 看各 agent 的 plugin 狀態，`devhub plugin update <agent> --yes`（或 `--all`）代為更新；MCP 為 `devhub_plugin` 的 `list`、`update`（需使用者同意），agent 只在你要求更新 devhub 時才會使用。見[從管理介面更新 plugin](docs/agents.md#從管理介面更新-plugin)。 (#44)

## 0.16.0 — 2026-12-01

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。不會轉換設定檔，已開啟的 agent session 不受影響。

- **服務所在的 worktree 被刪除時主動警示**：服務還在跑，但它所在的 worktree 已被刪除（或不再列在 Orca／`repos` 的清單）時，服務列與專案列的 worktree 下拉選單轉為橘色並標示「worktree 已刪除」（滑過可看說明），頁首多一顆「N 個服務在已刪除的 worktree」膠囊，不必再點開下拉選單才發現。暫時讀不到 worktree 來源時不會誤報；目錄已不存在則一律視為已刪除。 (#43)
- **一鍵切換或停止**：警示列提供「切換並重啟…」，先確認要切到哪個 worktree（預設主 checkout）再重啟，專案列可一次處理其中受影響的服務，也可直接停止；被 agent 保留的服務仍須先確認覆寫。切換與停止都寫入[活動紀錄](docs/usage.md#活動紀錄)並註明原 worktree 已刪除。 (#43)
- **agent 也看得到**：`devhub status`（文字與 `--json` 的 `worktreeMissing`）、MCP 的 `devhub_observe status` 與 session 開始的提示都會點出這個情況，並建議先問使用者再用 `devhub restart <服務> --worktree <路徑>` 切換或 `devhub stop` 停止；skill 也補上處理方式。 (#43)

## 0.15.9 — 2026-12-01

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。不會轉換設定檔，已開啟的 agent session 不受影響。

- **修復 Windows 上偶發「重啟或啟動 devhub 伺服器後什麼都沒發生」**：背景啟動 devhub 伺服器（`devhub server start`、介面的立即重啟）時，父程序在 Windows 上還握著 `server.log`，被 WMI 建立的 cmd.exe 偶爾因檔案共用衝突開不了它，整條命令就不執行、也沒有任何訊息——表現為啟動逾時、或重啟失敗卻說不出原因。現在寫完起始訊息就先關檔，再交給 cmd.exe 開啟。 (#42)
- **`--wait-claim` 回報的 `waitedMs` 改為實際等待時間**：先前只加總各次休眠，沒算每次重試請求的耗時，伺服器忙碌時會比實際短；現在從送出請求算到取得或放棄。 (#42)

## 0.15.8 — 2026-12-01

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。不會轉換設定檔，已開啟的 agent session 不受影響。

- **服務編輯器的路徑欄位可以直接選取**：工作目錄、envFile、copy、啟動前步驟的工作目錄、compose 檔、build context 旁新增「選取…」，在執行 devhub 的那台電腦開原生對話框，起始於該服務所屬專案目前選定的 worktree（沒有就用主 checkout）根目錄；選定後自動轉成欄位要的相對路徑，選到專案外會拒絕並說明；欄位仍可手改，沒有原生對話框時說明原因並請你手動輸入。worktree 初始化頁的 copy 與 deps 目錄也一樣。 (#41)
- **每個路徑欄位的標籤都寫明基準**：工作目錄、envFile 相對於專案根目錄，服務層 copy 相對於該服務的工作目錄（工作目錄之外自動寫成 `/` 開頭），沒選專案的 compose 檔與 context 是絕對路徑；改了工作目錄時，若 copy 內有相對於它的項目，編輯器會提醒重新確認。 (#41)
- **服務的 `path` 在介面改標為「代理路徑（URL 前綴）」**：它是 HTTPS 代理轉到該服務的網址前綴（例如 `/myapp-api`），不是檔案路徑，欄位提示也說明了這點；設定檔欄位名稱不變。 (#41)
- **設定面板的自備憑證檔、私鑰檔、憑證目錄也能選取，並可在檔案總管／Finder 顯示**：選取後仍須在家目錄底下，與儲存時的驗證相同；介面各路徑的完整對照見 [使用說明](docs/usage.md#路徑欄位與選取)。 (#41)

## 0.15.7 — 2026-12-01

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。不會轉換設定檔，已開啟的 agent session 不受影響。

- **代理「沒有對應路由」改成友善的說明頁**：用瀏覽器開到沒有服務的路徑（例如網址打錯、或服務還沒新增）時，不再只看到一行 `no route`，而是看到說明頁：列出目前設定的服務路徑與執行狀態（可直接點擊）、開啟管理介面的按鈕，以及「新增服務」的做法。把 `/` 配給某個服務的人不受影響，`/` 一有服務就直接由該服務回應；curl 等非瀏覽器請求仍回簡短文字與 404。 (#40)
- **代理錯誤頁（服務沒啟動、連不上）也跟著瀏覽器語言顯示繁中、英、日、韓四語系**：先前固定是繁體中文；樣式與管理介面一致，頁面自含、不載入任何外部資源，也不會顯示 port 以外的設定值。 (#40)
- **沒有服務佔用 `/` 時，開網域首頁直接進管理介面**：設好網域與 HTTPS 後開 `https://<網域>/` 會導向管理介面 `/devhub/`；若你關閉了「允許經代理網域開啟管理介面」，則顯示說明頁，教你怎麼開啟，並提示可先用 `http://127.0.0.1:4999`。把 `/` 配給服務的人不受影響。 (#40)
- **HTTPS 代理可用時，管理介面主動提示改用代理網域**：從 `http://127.0.0.1:4999` 開啟管理介面時，若代理已在運作且憑證有效，頁首下方會提示新網址與一鍵開啟按鈕；若尚未允許經代理開啟，會說明取捨後再提供「允許並開啟」。可關閉，記在該瀏覽器；已經從代理網域開啟、憑證失敗或代理異常時不顯示。 (#40)
- **「沒有 worktree 來源」提示改成頁首膠囊**：原本頁首下方一長段橘色文字，改成頁首的「worktree 來源」膠囊（異常橘點、用 git 來源綠點、Orca 正常時不顯示），點開看原因與解法（含設定檔位置與說明文件連結）；首次出現時另跳一張可關閉的通知卡，原因改變時再提示。 (#40)
- **修正 Windows 找不到 `orca` 時仍顯示 cmd 原文**：cmd 回報「不是內部或外部命令」（各語系）時，一律視為找不到指令，改顯示 devhub 自己的四語系說明。 (#40)

## 0.15.6 — 2026-12-01

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。不會轉換設定檔，已開啟的 agent session 不受影響。**行為改變**：DuckDNS 的「自動把 A 紀錄設為 127.0.0.1」現在預設開啟（設定檔沒寫 `tls.duckdnsSetIp` 視為開啟）；設定檔裡明確寫 `false` 的維持關閉。

- **DuckDNS 的 A 紀錄預設自動設定**：本機開發網域一定指向 `127.0.0.1`，所以測試連線與申請憑證時，只要公開 DNS 的 A 紀錄不是 `127.0.0.1`，devhub 就自動設定並等待生效（最多約 30 秒），再重新檢查解析，不必再自己到 duckdns.org 設定。這個選項移到設定面板的進階區塊並預設勾選，只有該子網域另作他用時才需要關閉。 (#39)
- **測試連線能分辨主機名稱解析失敗的原因**：用公開 DNS 查 A 紀錄，區分「公開 DNS 沒有 A 紀錄」「A 紀錄不是 `127.0.0.1`」與「公開 DNS 已是 `127.0.0.1`，但這台電腦解析不到」；最後一種再直接問本機 DNS：若是 A 紀錄設定前查過一次、還在快取舊的「沒有記錄」（負面快取），會告訴你約幾分鐘後自動生效與清除 DNS 快取的指令，不叫你改 hosts；只有持續查不到且不是快取（DNS rebinding 防護）才建議修改 hosts 檔。原本不論原因都叫你改 hosts。 (#39)
- **devhub 不會（或沒能）更新 DNS 時會明說**：你關掉自動設定、使用 Cloudflare（A 紀錄一律由你自己管理），或更新失敗時，測試結果、設定面板、憑證申請的紀錄與錯誤訊息都會明確寫出「devhub 不會（沒能）更新你的 DNS 記錄」，以及你要自己做什麼（到 duckdns.org 或 Cloudflare 的 DNS → Records 設定）。關閉自動設定時，測試結果提供「現在設定 A 紀錄」一次性按鈕；CLI 為 `devhub tls test --set-ip --yes`，MCP 為 `devhub_tls test` 加 `setIp` 與 `confirm`（會改對外 DNS，需使用者同意）。 (#39)
- **hosts 檔路徑依平台顯示**：Windows 為 `C:\Windows\System32\drivers\etc\hosts`（需系統管理員身分編輯），macOS、Linux 為 `/etc/hosts`（需 sudo）；設定面板、CLI、MCP 與 HTTPS 代理、疑難排解、Windows 文件的說明一致，介面支援繁中、英、日、韓四種語言。 (#39)

## 0.15.5 — 2026-12-01

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。不會轉換設定檔，已開啟的 agent session 不受影響。

- **補齊各 agent 外掛頁的作者與網站資訊**：Claude Code 外掛頁不再顯示「不明的開發者」，改為作者 vantist；Codex 外掛頁的「網站」不再是「無法取得」，會連到 https://devhub.vantist.dev；Antigravity 也補上作者、官網、原始碼與授權。既有安裝更新到這版後才會看到。 (#38)
- **更新檢查改以原始碼位置判斷來源**：外掛的官網改指向 devhub.vantist.dev 後，版本檢查仍然從 GitHub 的 DevHub repo 取得新版，不受影響。 (#38)

## 0.15.4 — 2026-12-01

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。不會轉換設定檔，已開啟的 agent session 不受影響。

- **修正只裝 Claude 桌面 App 的 Windows 機器無法從管理介面重啟 devhub 伺服器**：重啟程序現在一律用目前執行中的 node 與 plugin 的絕對路徑，不再依賴 PATH；PATH 上沒有 `npm` 時改用 node 隨附的 npm，兩者都沒有就明確說明原因與替代做法。 (#37)
- **重啟失敗不再永遠卡在「正在重啟中」**：重啟程序失敗或逾時時，會立刻解除鎖定，管理介面顯示失敗原因（取自 `server.log`），稽核紀錄與 `server.log` 也會記下原因，可以直接再試。 (#37)
- **agent 在沒有 `devhub`、`node`、`claude` 指令的機器上也能操作**：啟動提示、skill 與文件改提供不依賴 PATH 的絕對路徑寫法與 MCP 替代方式，新增 Windows 文件〈只安裝 Claude 桌面 App 的機器〉；沒有 `claude` 指令時，plugin 更新提示改說在 Claude App 內用 `/plugin` 介面更新。 (#37)

## 0.15.3 — 2026-12-01

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。不會轉換設定檔。這版沒有功能變化，是為後續的原始碼目錄整理做準備。

- **為原始碼目錄整理做準備，使用上沒有差異**：伺服器、更新檢查與管理頁面現在不再假設程式檔案都放在根目錄，之後整理目錄結構時，已安裝的版本可以順利升級、管理頁面不會失效。 (#36)

## 0.15.2 — 2026-12-01

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。不會轉換設定檔。重啟前，執行中的舊版伺服器讀不懂新的版本標題格式，新版提示裡的「更新內容」會暫時空白，重啟後恢復。

- **更新紀錄改為面向使用者並附出處連結**：每版標題帶發布日期，每一條說明對你的影響與需要做的事（例如要不要重啟），並附對應的 commit 連結；尚未合併的新條目先連到 PR。 (#33)
- **新版提示與 CLI 顯示發布日期與連結**：管理介面的「更新內容」與 `devhub plugin check` 顯示每版的發布日期，更新內容裡的 commit、PR 連結可直接點開（只開放 DevHub repo 的連結）；官網更新紀錄頁也顯示日期與 commit 連結。 (#33)

## 0.15.1 — 2026-12-01

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。不會轉換設定檔，已開啟的 agent session 不受影響。

- **修正 Windows 上外部指令的錯誤訊息亂碼**：沒有安裝 Orca 時，頁首提示曾顯示成亂碼（繁中 Windows 以 Big5 回報錯誤，卻被當成 UTF-8 解讀）。現在 orca、git、podman、docker、glab 等外部指令的輸出會依系統編碼正確顯示，服務 Log 與容器 Log 也一樣；macOS、Linux 不受影響。 ([`453f2b9`](https://github.com/vantist/DevHub/commit/453f2b9))
- **找不到指令時顯示 devhub 自己的多語系提示**：找不到 orca 指令時，頁首顯示「找不到 orca 指令，請確認已安裝並在 PATH 中，或設定環境變數 `ORCA_CLI_COMMAND`」（四種語言），不再顯示系統的原始訊息。 ([`453f2b9`](https://github.com/vantist/DevHub/commit/453f2b9))
- **沒有 worktree 可選時不再顯示空的下拉選單**：沒有 worktree 來源或該專案沒有 worktree 時，服務列、專案列（含「混合」）與組合編輯器改顯示「—」；有 worktree 時行為不變。 ([`453f2b9`](https://github.com/vantist/DevHub/commit/453f2b9))

## 0.15.0 — 2026-12-01

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。不會轉換設定檔，已開啟的 agent session 不受影響。

- **修正設定面板輸入 DNS token 按「套用」後欄位被清空、標籤仍顯示「未設定」**：env 檔路徑留空時整個套用被拒絕，token 沒有寫入。現在路徑留空代表使用預設路徑（欄位下方標明預設值）；寫入 token 後會讀回確認，失敗（路徑不可寫、權限、讀不回）會顯示含檔案路徑的明確錯誤，並保留輸入的 token 方便重試；成功時輸入框清空（不回顯）、標籤改為「已設定」並顯示「token 已寫入」，面板留在原處。 ([`3a88782`](https://github.com/vantist/DevHub/commit/3a88782))
- **env 檔路徑可以選取**：欄位旁新增「選取…」，由執行 devhub 的那台電腦開啟系統的選檔對話框（macOS、Windows、Linux 的 `zenity`／`kdialog`），只取得路徑、不讀檔案內容；沒有桌面或缺少程式時會說明並改為手動輸入。 ([`3a88782`](https://github.com/vantist/DevHub/commit/3a88782))
- **已存的位置可在檔案管理員顯示**：token 標籤與憑證目錄的路徑變成連結，點擊會在 Finder／檔案總管中顯示該檔；只能開啟設定中的 env 檔與憑證目錄，不接受任意路徑。 ([`3a88782`](https://github.com/vantist/DevHub/commit/3a88782))
- **憑證目錄顯示與實際一致**：面板顯示實際使用的完整路徑。新建的 Windows 設定檔預設與 token 檔同放在 `%APPDATA%\devhub`；**既有設定不改動**（已使用 `~/.config/devhub/certs` 的 Windows 使用者，憑證位置不變）。 ([`3a88782`](https://github.com/vantist/DevHub/commit/3a88782))
- **DuckDNS 專用項目標明**：「申請前把 A 紀錄設為 127.0.0.1」與「TXT 解析器」標題加上「DuckDNS 專用」。 ([`3a88782`](https://github.com/vantist/DevHub/commit/3a88782))

## 0.14.0 — 2026-12-01

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。不會轉換設定檔，已開啟的 agent session 不受影響。

- **管理介面支援繁體中文、英文、日文、韓文**：頁首新增語言選單，切換立即生效、不必重新整理；預設依瀏覽器語言，選擇會記在瀏覽器。伺服器回傳的錯誤訊息暫時仍是繁體中文，CLI、MCP 與 API 的輸出不變。 ([`609c35d`](https://github.com/vantist/DevHub/commit/609c35d))

## 0.13.1 — 2026-12-01

**升級須知**：只改給 agent 讀的說明文字，**不需重啟 devhub 伺服器**。已開啟的 agent session 重開後才會看到新說明。

- **agent 的操作說明改用英文並重寫**：skill、MCP 工具說明、`/devhub:*` 指令與啟動提示改為英文，agent 對英文指示較穩定；CLI 訊息與使用者文件不變。 ([`c7fffb2`](https://github.com/vantist/DevHub/commit/c7fffb2))
- **skill 更精簡**：主檔從 128 行縮到 94 行，詳細內容拆到參考文件，agent 需要時才讀。 ([`c7fffb2`](https://github.com/vantist/DevHub/commit/c7fffb2))
- **agent 更少打擾你**：只有需要你同意的操作才會詢問，其餘（重啟、保留、讀 Log、`env` 等）agent 自行處理。 ([`c7fffb2`](https://github.com/vantist/DevHub/commit/c7fffb2))
- **MCP 工具說明更精簡**：行為、參數與結束碼不變。 ([`c7fffb2`](https://github.com/vantist/DevHub/commit/c7fffb2))

## 0.13.0 — 2026-12-01

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。不會轉換設定檔，舊設定檔照常運作。

- **組合與專案的「全部啟動／重啟／停止」改為平行執行**：沒有依賴關係的服務同時啟動，速度更快；停止與重啟時依反向依賴（下游先停）。**行為變更**：沒設定 `dependsOn` 的服務不再依序等待；需要先後請設定 `dependsOn`，或把 `stackConcurrency` 設為 `1` 回到逐一執行。 ([`ecd8c91`](https://github.com/vantist/DevHub/commit/ecd8c91))
- **失敗只影響下游**：某個服務啟動失敗時，依賴它的服務不會啟動並標示 `blocked` 與原因，不相關的服務照常完成；CLI、MCP 的結束碼與輸出格式不變。 ([`ecd8c91`](https://github.com/vantist/DevHub/commit/ecd8c91))
- **新增設定 `stackConcurrency`**：限制同時啟動的服務數，預設 4，避免一次起太多服務吃滿機器。見[設定說明](docs/configuration.md#欄位說明)與[使用說明](docs/usage.md#組合)。 ([`ecd8c91`](https://github.com/vantist/DevHub/commit/ecd8c91))

## 0.12.1 — 2026-12-01

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。不會轉換設定檔；已開啟的 agent session 重開後才會看到新的 MCP 與 CLI 說明。

- **頁首常駐版本標籤**：devhub 標題旁固定顯示執行中的版本（例如 `v0.12.1`）；點開可看已安裝的版本（與執行中不同時提示需要重啟），並連到該版的 GitHub Release 與更新紀錄。關閉版本檢查（`DEVHUB_NO_UPDATE_CHECK=1`）時標籤照樣顯示。 ([`9aab6a7`](https://github.com/vantist/DevHub/commit/9aab6a7))
- **新版提示直接列出更新內容**：「新版」與「需重啟伺服器」提示會列出從目前版本到新版之間每一版的重點，標示哪些版本需要重啟，可展開完整內文，並附官網更新紀錄連結。取不到更新紀錄時只是不顯示這一區，不影響其他功能。 ([`9aab6a7`](https://github.com/vantist/DevHub/commit/9aab6a7))
- **CLI 與 MCP 也看得到更新內容**：`devhub plugin check` 有新版時列出各版重點與更新紀錄連結，`--lang en` 取英文版，`--json` 提供完整內容。 ([`9aab6a7`](https://github.com/vantist/DevHub/commit/9aab6a7))
- **對話框的標題與按鈕列固定**：服務編輯器、組合編輯器、worktree 初始化、設定等內容很多時，標題與底部按鈕不再被捲走，只有中間內容捲動；手機瀏覽器也適用。 ([`9aab6a7`](https://github.com/vantist/DevHub/commit/9aab6a7))

## 0.12.0 — 2026-11-30

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。不會轉換設定檔，已開啟的 agent session 不受影響。

- **管理介面可直接重啟 devhub 伺服器**：「需重啟伺服器」提示新增「立即重啟 devhub 伺服器」按鈕。按下後先確認（只重啟 devhub 伺服器、受管服務不受影響，代理與介面會中斷數秒），完成後頁面自動重新載入；超過 90 秒會提示執行 `devhub server status` 並查看 `server.log`。不是用 `devhub server` 指令啟動的伺服器無法使用此按鈕，請自行停止後用 `devhub server start`。CLI 與 MCP 本來就有 `server restart`，對照見 [CLI 與介面功能對照](docs/cli-parity.md)。 ([`55691bb`](https://github.com/vantist/DevHub/commit/55691bb))

## 0.11.2 — 2026-11-30

**升級須知**：只改文案，**不需重啟 devhub 伺服器**。

- **重新說明產品定位**：首頁、README 與各 plugin 的描述改為「給 AI agent 驅動開發用的本機開發工具」，入門頁補上「定時自動重啟」與「初始化後執行指令」的範例句；功能沒有變動。 ([`786552c`](https://github.com/vantist/DevHub/commit/786552c))

## 0.11.1 — 2026-11-30

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。不會轉換設定檔。重新整理介面即可看到新標示；已開啟的 agent session 重開後才會看到新的 MCP 與 CLI 說明。

- **DNS 供應商 token 一律由你在介面輸入，不經過 agent**：設定面板的 Cloudflare、DuckDNS token 欄位旁標明「只在這裡輸入；請勿貼進對話」；MCP 與文件也要求 agent 遇到需要 token 時，請你到管理介面（設定 → 憑證 Let's Encrypt → DNS 供應商）輸入。 ([`5db62ff`](https://github.com/vantist/DevHub/commit/5db62ff))
- **缺少或錯誤時，訊息會告訴你去哪裡輸入**：找不到 token、Cloudflare 回 401／403、DuckDNS 拒絕時，憑證申請、`tls test`、`proxy status` 的錯誤訊息都附上輸入位置；訊息不含 token。 ([`5db62ff`](https://github.com/vantist/DevHub/commit/5db62ff))
- **釐清兩種 token**：CLI 的 `--token-stdin`、`--token-file`、`--clear-token` 仍可使用（給你自己在終端機用），agent 不會代為執行；管理 API token（`devhub server token`）是另一回事。 ([`5db62ff`](https://github.com/vantist/DevHub/commit/5db62ff))
- **文件修正**：更新設定面板截圖，並修正 [HTTPS 反向代理](docs/https-proxy.md#設定面板)中「TLS 設定不開放給 CLI」與實際不符的說明。 ([`5db62ff`](https://github.com/vantist/DevHub/commit/5db62ff))

## 0.11.0 — 2026-11-30

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。設定檔會在啟動時自動轉換（先備份為 `.bak-<時間>`，只新增選填欄位、資料不變），轉換後更舊的 devhub 無法再開啟該檔案。已開啟的 agent session 重開後才會看到新的 MCP 與 CLI 說明。

- **worktree 初始化可在複製與相依性之後執行指令（`run`）**：用來處理複製不了的本機專用設定，例如被 git 追蹤、但主 checkout 有本機修改的檔案（新 worktree 拿到的是 git 版本，前端因此白畫面）。每個 worktree 全部成功後才記錄、只跑一次，`worktree-init apply --force` 才會重跑；任一指令失敗時服務不會啟動，原因寫進服務 Log，下次啟動重試。專案層與服務層都能設定，「worktree 初始化」設定頁與服務編輯器都有 `run` 欄位。規則與範例見 [worktree 初始化](docs/configuration.md#worktree-初始化)。 ([`209aee7`](https://github.com/vantist/DevHub/commit/209aee7))

## 0.10.0 — 2026-11-30

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。設定檔會在啟動時自動轉換（先備份為 `.bak-<時間>`，只新增選填欄位、資料不變），轉換後更舊的 devhub 無法再開啟該檔案。已開啟的 agent session 重開後才會看到新的 MCP 與 CLI 參數。

- **服務定時重啟**：服務新增選填欄位 `restartAt`（每天固定時間，例如 `["04:00", "13:30"]`），適合授權每日到期的開發伺服器。只重啟執行中的服務；被 agent 保留的服務略過，電腦睡眠或 devhub 沒在執行而錯過的時間不補跑。每次自動重啟與略過都寫入活動紀錄，服務列顯示「下次重啟」。規則見[定時重啟](docs/configuration.md#定時重啟)。 ([`b5c5b4b`](https://github.com/vantist/DevHub/commit/b5c5b4b))
- **介面、CLI、MCP 都能設定**：服務編輯器新增「定時重啟」區塊；CLI 用 `devhub service restart-at <服務> [list|add|remove|set|clear] [HH:MM ...]`，MCP 用 `devhub_service` 的 `restart-at`，設定後立即生效。agent 用法見[給 agent 使用](docs/agents.md#定時重啟給-agent)。 ([`b5c5b4b`](https://github.com/vantist/DevHub/commit/b5c5b4b))

## 0.9.3 — 2026-11-30

**升級須知**：只改管理介面，**不需重啟 devhub 伺服器**，重新整理頁面即可。

- **服務表格的列高亮**：滑鼠移到組合列、組合內子服務列或單一服務列時，該列背景微幅變色，方便辨識目前所在的列；鍵盤焦點在列內按鈕時也有同樣提示，觸控裝置不會黏住高亮。 ([`54cf510`](https://github.com/vantist/DevHub/commit/54cf510))

## 0.9.2 — 2026-11-30

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。不會轉換設定檔，已儲存的專案層設定照常生效。

- **worktree 初始化的「帶入建議」優先寫進服務層**：只屬於單一服務的設定檔（例如該服務目錄下的 `appsettings.Development.json`）與相依性目錄，建議改放服務層；專案層只放多個服務共用的項目。設定頁的「帶入建議」會先把服務層建議放在各服務列（顯示「待儲存」），按「儲存」時一併寫入。 ([`0b5ba3b`](https://github.com/vantist/DevHub/commit/0b5ba3b))
- **API、CLI、MCP 的建議結果新增服務層項目**：`suggest` 多了 `serviceProposals`（可用 `service update` 寫入），`proposal`、`copy`、`deps` 改為只含專案層項目。 ([`0b5ba3b`](https://github.com/vantist/DevHub/commit/0b5ba3b))

## 0.9.1 — 2026-11-30

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。設定檔會在啟動時自動轉換（先備份為 `.bak-<時間>`，只新增選填欄位、資料不變），轉換後更舊的 devhub 無法再開啟該檔案。已開啟的 agent session 重開後才會看到新的 MCP 與 CLI 參數。

- **worktree 初始化的建議改為「依服務」**：只看有設定服務的專案，範圍縮到各服務所在目錄與其 `envFile`，不再掃整個 repo 的被忽略檔，候選大幅減少。單一服務可用 `devhub worktree-init suggest --service <服務>`。 ([`74151ac`](https://github.com/vantist/DevHub/commit/74151ac))
- **服務層的 worktree 初始化設定**：服務可選填 `worktreeInit`，與專案層設定合併（複製清單取聯集），服務編輯器新增對應區塊並可一鍵「帶入建議」；既有設定與行為不變。規則見 [worktree 初始化](docs/configuration.md#worktree-初始化)。 ([`74151ac`](https://github.com/vantist/DevHub/commit/74151ac))
- **worktree 初始化有獨立的設定頁**：頁首新增按鈕，每個專案一張卡片，可檢視與編輯專案層設定，看出哪些服務覆蓋了它與合併後實際生效的結果；「帶入建議」只是輔助，確認後才儲存。 ([`74151ac`](https://github.com/vantist/DevHub/commit/74151ac))

## 0.9.0 — 2026-11-30

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。設定檔與狀態檔會在啟動時自動轉換（先備份為 `.bak-<時間>`，只新增選填欄位、資料不變），轉換後更舊的 devhub 無法再開啟。已開啟的 agent session 重開後才會看到新的 MCP tool 與 CLI 指令。

- **新 worktree 自動初始化**：第一次在某個 worktree 啟動專案的服務時，自動從主 checkout 複製被 git 忽略的設定檔（例如 `.env*`、`appsettings*.json`；範圍由 `worktreeInit.<專案>.copy` 與專案根目錄的 `.worktreeinclude` 決定，已存在的檔案不覆蓋），並處理 `node_modules`：lockfile 與主 checkout 相同就連結過去（Windows 用 junction，不需開發者模式），不同就實際安裝，切換分支後自動轉換。每個目錄可選 `auto`、`install`（例如 Next.js／Turbopack 不接受 worktree 外的連結）或 `off`；dotnet、uv、go 只提示建議指令。沒設定的專案行為與過去完全相同。見 [worktree 初始化](docs/configuration.md#worktree-初始化)。 ([`5bc7a70`](https://github.com/vantist/DevHub/commit/5bc7a70))
- **`devhub worktree-init` 與管理介面面板**：CLI 與 MCP `devhub_worktree_init` 可一次替所有專案產生建議（只列路徑、不讀檔案內容）、批次寫入設定、對現有 worktree 手動重做；管理介面「更多 → worktree 初始化」一次列出所有專案的建議，勾選後一起套用，已設定的專案不會被覆蓋。 ([`0b796ee`](https://github.com/vantist/DevHub/commit/0b796ee))
- **網站新增更新紀錄頁**：介紹首頁顯示目前版本號，並新增中英文的更新紀錄頁。 ([`2b3a88b`](https://github.com/vantist/DevHub/commit/2b3a88b))
- **HTTPS 代理建議改為 Let's Encrypt**：文件把 Let's Encrypt（DuckDNS／Cloudflare）列為建議做法，本機自簽 CA 列為備案，並補上各模式的對照表。 ([`0025930`](https://github.com/vantist/DevHub/commit/0025930))

## 0.8.0 — 2026-11-30

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。不會轉換設定檔。已開啟的 agent session 重開後才會載入新的 MCP 與 hook；Codex、Antigravity 要重新安裝（見 [給 agent 使用](docs/agents.md)）才會有自動註冊。

- **Codex、Antigravity 自動註冊 MCP server**：安裝 plugin 後不必再手動 `codex mcp add`、`agy mcp add`。Codex 約 0.147.0 起支援；更舊的版本仍只有 skill，MCP 需手動註冊。注意：Codex 不載入 hook，仍沒有 SessionStart 提示；兩者啟動 MCP server 時的目錄是 plugin 目錄，使用 `here` 要傳 `cwd` 參數。 ([`b9c70ab`](https://github.com/vantist/DevHub/commit/b9c70ab))
- **Antigravity 也有 SessionStart 提示**：行為與 Claude Code 相同（含 autoStart），Claude Code 不受影響。 ([`b9c70ab`](https://github.com/vantist/DevHub/commit/b9c70ab))
- **新增 `SECURITY.md`**：說明透過 GitHub 私下回報弱點，只支援最新版。 ([`b9c70ab`](https://github.com/vantist/DevHub/commit/b9c70ab))
- **修正 Windows 上重啟 devhub 伺服器後接管不到服務**：原本重啟後該服務會顯示「被占用」；現在照常接管、pid 不變。 ([`a685f3b`](https://github.com/vantist/DevHub/commit/a685f3b))
- **修正 Windows 上容器的相對 volume**：`./seed:/seed` 的容器側原本被轉成反斜線，現在只轉主機側。 ([`a5f911d`](https://github.com/vantist/DevHub/commit/a5f911d))
- **Windows 納入必過的自動測試**：測試改為跨平台，之後的版本在 Windows 上也會通過全部測試。 ([`379d892`](https://github.com/vantist/DevHub/commit/379d892))

## 0.7.0 — 2026-11-30

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。不會轉換設定檔；已開啟的 agent session 重開後才會看到新的 MCP 參數。**發佈位置改變**：從 0.7.0 起只在 GitHub 發佈，舊的來源不再更新，**已安裝的使用者要自行遷移**（見下方「發佈改由 GitHub」）。

- **發佈改由 GitHub**：repo 搬到 <https://github.com/vantist/DevHub>，舊的程式碼庫不再更新。安裝改用簡寫：`claude plugin marketplace add vantist/DevHub`、`codex plugin marketplace add vantist/DevHub`、`agy plugin install https://github.com/vantist/DevHub`。**已從舊來源安裝的使用者**，0.6.x 的版本檢查連不到新版、不會提示，請執行下方指令： ([`66b44f6`](https://github.com/vantist/DevHub/commit/66b44f6))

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

  設定檔、服務與稽核紀錄（`~/.config/devhub`）不受影響；開過 `autoUpdate` 的人遷移後再執行一次 `devhub plugin autoupdate on`，`settings.json` 裡殘留的舊來源會換成 `vantist/DevHub`（其餘設定保留）。0.7.0 起，`devhub plugin check` 與 SessionStart hook 發現 Claude Code 登記的 marketplace 來源不是 `vantist/DevHub`（本機目錄除外）時，會附上這組遷移指令。細節見 [給 agent 使用](docs/agents.md)的「從舊來源遷移」。
- **新版檢查改為直接讀 GitHub**：`devhub plugin check`、SessionStart hook 與管理介面不再需要 git；連不上 GitHub 時才退回 git。 ([`66b44f6`](https://github.com/vantist/DevHub/commit/66b44f6))
- **保留（claim）可等待：`--wait-claim <時間>`**：被其他 session 保留時，可等到對方 release 或保留到期後再繼續（格式同 `--ttl`，上限 30 分鐘）；逾時仍以 exit 5 結束並說明等了多久與持有者。MCP 參數為 `waitClaim`（上限 5 分鐘）。不加時行為不變。 ([`ae0d5fc`](https://github.com/vantist/DevHub/commit/ae0d5fc))
- **改採 MIT 授權**：新增 `LICENSE`，並在 `package.json`、plugin 資訊、README 與介紹首頁標示。 ([`26e63cb`](https://github.com/vantist/DevHub/commit/26e63cb))
- **自動化測試與發版**：GitHub Actions 在 macOS、Linux、Windows 跑測試與 CodeQL 掃描，打 `vX.Y.Z` tag 時自動建立 GitHub Release；介紹首頁改由 GitHub Pages 發佈，網址仍是 `devhub.vantist.dev`。 ([`66b44f6`](https://github.com/vantist/DevHub/commit/66b44f6))
- **範例與文件改用中性名稱**：範例、測試與文件改用 `demoapi`、`web` 等名稱，移除特定網路環境專用的說明。 ([`66b44f6`](https://github.com/vantist/DevHub/commit/66b44f6))

## 0.6.0 — 2026-11-30

**升級須知**：**不需重啟 devhub 伺服器**，也不會轉換設定檔。已開啟的 agent session 重開後才會看到新的 MCP tool。**行為收緊**：舊的 `devhub_restart`、`devhub_start` 若用 `switch` 換 worktree，現在需要 `confirm: true`，缺少時回錯誤。

- **MCP 功能與 CLI 一致，改為依類別分組**：原本 9 個 tool 只涵蓋常用操作；現在 13 個分組 tool（`devhub_ops`、`devhub_observe`、`devhub_service` 等，以 `action` 區分子操作）涵蓋 CLI 全部功能。需要確認的操作（刪除服務與組合、`proxy renew`、`tls apply`、`machine stop`、`switch`、`server restart` 等）必須帶 `confirm: true`。刻意不提供：寫入 token、`logs --follow`（改用 `since` 輪詢）、`service show --reveal`。舊的 9 個 tool 名稱與參數照常運作。文件與 skill 建議：有 MCP 的 client 優先用 MCP、CLI 備援，同一個 agent 不要混用。 ([`90dc672`](https://github.com/vantist/DevHub/commit/90dc672))
- **修正「傳送測試通知」按了沒反應也沒提示**：現在按下時重新檢查權限，並在面板內說明結果（被封鎖、非安全來源、瀏覽器拒絕、瀏覽器未回報已顯示）；macOS 系統通知被關、專注模式等瀏覽器偵測不到的情況，附上檢查清單。 ([`90dc672`](https://github.com/vantist/DevHub/commit/90dc672))

## 0.5.0 — 2026-11-28

**升級須知**：更新後**需要重啟 devhub 伺服器**（受管服務不受影響）。設定檔與狀態檔會在啟動時自動轉換（先備份為 `<檔名>.bak-<時間>`）。

- **更新免重啟，只有核心變更才需重啟**：管理介面直接由已安裝的最新版本提供，plugin 更新後頁面顯示「介面已更新」，重新整理即套用；只有核心變更才需要重啟 devhub 伺服器，且重啟不會停掉受管服務（pid 不變、連線不中斷）。更新提示會分別說明「不需重啟」「需要重啟」「介面已更新」。**這次更新需要重啟。** ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **設定檔與狀態檔有格式版本，舊格式自動轉換**：載入舊格式時先備份再轉換；遇到比自己新的格式會拒絕啟動並提示升級。更新提示會註明「啟動時會自動轉換設定」。**這次更新會轉換設定檔與狀態檔**（備份後）。 ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **管理 API 協定版本**：新 CLI 遇到沒有某支 API 的舊伺服器時，會提示執行 `devhub server restart`；舊 CLI 對新伺服器照常運作。 ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **介紹首頁與文件支援繁體中文與英文**：新增英文首頁 `/en/`、`README.en.md` 與 `docs/en/`，頁首可切換語言，並新增[術語表](docs/glossary.md)固定譯法。 ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **管理 API token（選用）**：`devhub server token on|off|regenerate|url`，預設關閉、行為與過去相同；啟用後 CLI、MCP、plugin 自動帶 token，網頁用 `?token=` 首次登入。 ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **可關閉代理網域上的管理介面**：`server.adminViaProxy` 預設 `true`；設為 `false`（`devhub server proxy-admin off` 或設定面板勾選）時，代理網域的 `/devhub/` 回 404，管理介面只能用 `http://127.0.0.1:4999`。 ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **env 值預設遮蔽**：管理介面與 `devhub service show` 預設把 `env`、`environment`、`build.args` 的值顯示為 `***`，需要原值請加 `--reveal`；編輯表單會自動取原值，不會把 `***` 存回去。 ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **安全審查修正**：管理介面加上防被嵌入與跨站請求的保護、擋掉 Windows 磁碟機路徑、設定匯出與環境快照遮蔽網址內的帳密、狀態與 Log 檔案權限收緊。威脅模型見[開發與維護](docs/development.md#安全模型)。 ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))

## 0.4.0 — 2026-11-28

本版與 0.3.3 同一天發佈；MCP server、服務依賴與健康檢查、本機自簽 CA、新版提示與 plugin 自動更新請見 0.3.3。

- **反向代理進階功能**：子網域路由、前綴改寫、請求與回應標頭操作、Host 與 `X-Forwarded-*` 選項、上游逾時、瀏覽器端 HTTP/2、後端未啟動時的說明頁；管理介面可直接編輯。 ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))
- **容器可由 Containerfile／Dockerfile 建置**：新增 `build` 欄位，依 context 內容判斷是否需要重建，建置輸出顯示在 Log 面板，可設逾時與取消。 ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))
- **容器也能設就緒檢查，並可檢視環境**：容器可設 `healthcheck`；程序服務可設 `envFile` 與 `requires`（讀 `.nvmrc`、`global.json`、`.tool-versions`、`mise.toml`，只警告）；`devhub env`、介面的環境快照與 MCP `devhub_env` 可檢視環境（敏感值遮蔽）。 ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))
- **服務編輯表單更精簡**：預設只顯示必要欄位，選填欄位依主題收成可展開區塊，標題旁顯示已設定數量，有值時自動展開；存檔內容不變。 ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))
- **修正切換 worktree 後「全部重啟」的衝突處理**：組合卡片先選了新 worktree 再按「全部重啟」或「啟動其餘」，遇到成員正被其他組合使用時，衝突面板預設改為「切換到新 worktree 並重啟」，「保留目前 worktree」為次要選項；專案列的衝突面板同。 ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))
- **合併回應標頭欄位**：舊的 `rewriteHeaders` 併入 `responseHeaders`（值可為字串、`null` 或 `[{from,to}]`）；舊設定檔不用改仍可運作，介面存檔後只留新欄位。 ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))

## 0.3.3 — 2026-11-28

- **MCP server、plugin 自動更新、新版檢查**：`devhub mcp` 讓 agent 直接查詢與操作服務；`devhub plugin autoupdate`、`check` 與 `/devhub:update` 管理 plugin 更新，SessionStart hook 與管理介面頁首會提示新版（`DEVHUB_NO_UPDATE_CHECK=1` 可停用）。 ([`3edd410`](https://github.com/vantist/DevHub/commit/3edd410))
- **服務依賴與健康檢查**：新增 `dependsOn`（`service_started`、`service_healthy`）與 `healthcheck`（http、tcp、exec），組合依依賴順序啟動。 ([`3edd410`](https://github.com/vantist/DevHub/commit/3edd410))
- **本機自簽 CA**：`tls.mode` 新增 `local-ca`（devhub 自簽，不需網域與 token）與 `custom`（自備憑證），與 Let's Encrypt 並列三選一。 ([`3edd410`](https://github.com/vantist/DevHub/commit/3edd410))

## 0.3.2 — 2026-11-26

此版是第一個有版號的版本，涵蓋先前未標版本的所有功能。

- **本機 dev server 啟動器**：服務矩陣、組合（stack）啟停、多 worktree 切換、管理介面與 Log 視窗。 ([`34a167e`](https://github.com/vantist/DevHub/commit/34a167e))
- **內建 HTTPS 反向代理**：搭配 Let's Encrypt（Cloudflare、DuckDNS 的 DNS-01），取代 Caddy。 ([`34a167e`](https://github.com/vantist/DevHub/commit/34a167e))
- **Podman／Docker 容器服務**：與程序服務共用啟停、狀態與組合流程。 ([`f283336`](https://github.com/vantist/DevHub/commit/f283336))
- **`devhub` CLI 與 skill**：agent 可重啟與管理服務；加入 actor 標示、稽核紀錄與保留（claim）機制。 ([`ff9353d`](https://github.com/vantist/DevHub/commit/ff9353d))
- **agent plugin**：Claude Code、Codex、Antigravity 可安裝 skill、CLI 與指令；新增 `devhub server` 指令，從 plugin 目錄啟動、停止與重啟伺服器。 ([`40d0bff`](https://github.com/vantist/DevHub/commit/40d0bff))
- **Windows 原生執行**：集中處理作業系統差異，附 Windows 驗收清單。 ([`a8ea282`](https://github.com/vantist/DevHub/commit/a8ea282))
- **共用設計系統與介紹首頁**：管理介面與首頁套用同一套設計。 ([`a8ea282`](https://github.com/vantist/DevHub/commit/a8ea282))
