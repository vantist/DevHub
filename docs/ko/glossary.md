---
title: "용어집"
---

[← README로 돌아가기](../../README.ko.md)｜[문서 목차](README.md)｜[繁體中文](../glossary.md)｜[English](../en/glossary.md)

# 용어집

소개 페이지와 문서에서 쓰는 고정 번역어입니다. 새 용어는 먼저 여기에 추가한 뒤 문서를 씁니다. 영어 버전(`docs/en/`, `site/en/`)은 영어 열을 쓰고 일본어 버전(`docs/ja/`, `site/ja/`)과 한국어 버전(`docs/ko/`, `site/ko/`)은 관리 UI 용어집(`src/ui/i18n/GLOSSARY.md`)의 번역어에 맞춥니다.

목차: [작성 규칙](#작성-규칙)・[고정 번역어](#고정-번역어)・[원문 그대로 두는 것](#원문-그대로-두는-것)・[피해야 할 중국 본토 용어](#피해야-할-중국-본토-용어)

## 작성 규칙

- 번체 중국어는 대만 표현을 쓰며 중국어 문장은 전각 문장 부호(，。：；！？「」（）)를 씁니다.
- 중국어와 영어, 숫자, 인라인 코드 사이에는 반각 공백을 하나 넣습니다(예: "port 與路徑", "Node 20 以上"). 전각 문장 부호 옆에는 공백을 넣지 않습니다.
- 코드, 명령, 설정 필드, 파일 이름, 경로는 번역하지 않습니다.
- `agy`는 Antigravity의 명령 이름입니다. 문장에서는 항상 "Antigravity"라고 쓰고 `agy`는 명령, 코드 블록, 파일 이름, 경로 안에서만 씁니다.
- 기존 고유 명사(제품, 모듈, 서비스, 패키지)는 줄이지 않고 전체 이름으로 씁니다.

## 고정 번역어

| 번체 중국어 | 영어 | 비고 |
|---|---|---|
| 程序 | process | 사이트 전체에서 程序를 쓰고 行程이나 進程은 쓰지 않습니다 |
| port | port | 중국어에서는 항상 "port"라고 쓰고 連接埠이나 端口는 쓰지 않습니다 |
| 設定、設定檔 | configuration, config file | 配置는 쓰지 않습니다 |
| 檔案 | file | 文件은 "문서"만 뜻합니다(예: 文件導覽, 문서 목차) |
| 服務 | service | |
| 服務矩陣 | service matrix | UI 메인 화면의 서비스 목록 |
| 組合 | stack | 의존성 그래프를 따라 병렬로 시작하는 서비스 그룹. 코드와 CLI에서는 `stack`을 씁니다 |
| 專案 | project | "프로젝트"의 뜻으로 項目은 쓰지 않습니다. "항목(item)"의 뜻인 項目은 대만에서 올바른 표현이므로 쓸 수 있습니다(예: 排除的項目) |
| 容器、映像 | container, image | |
| 就緒 | ready, readiness | 서비스가 트래픽을 받을 수 있는 상태. `ready`와 `health` 필드는 번역하지 않습니다 |
| 健康檢查 | health check | `healthcheck` 필드는 번역하지 않습니다 |
| 依賴 | dependency | |
| 反向代理、代理 | reverse proxy, proxy | |
| 路徑前綴 | path prefix | |
| 子網域 | subdomain | |
| 憑證 | certificate | |
| 本機 CA | local CA | devhub가 직접 생성하는 루트 CA |
| 自備憑證 | your own certificate | `tls.mode`가 `custom` |
| 管理介面 | admin UI | 웹 UI. 관리 API는 "management API"라고 부릅니다 |
| 接管 | take over | port를 점유한 외부 프로세스를 중지한 뒤 devhub가 서비스를 시작하는 것 |
| 強制停止 | force stop | |
| 保留（claim） | claim | agent가 서비스를 claim해 다른 세션이 전환하지 못하게 하는 것 |
| 稽核紀錄 | audit log | 파일 `audit.jsonl`. UI 패널은 活動紀錄(활동 기록)라고 부릅니다 |
| 環境快照 | environment snapshot | |
| 遮蔽 | mask | 민감한 값을 `***`로 바꾸는 것 |
| 重新建置 | rebuild | |
| 啟動前（prestart） | prestart | 필드 이름은 번역하지 않습니다 |
| worktree 初始化 | worktree initialization | 새 worktree에서 서비스를 처음 시작할 때 설정 파일을 복사하고 의존성을 처리하는 것. `worktreeInit` 필드는 번역하지 않습니다 |
| 主 checkout | main checkout | 프로젝트의 원래 작업 디렉터리(추가 worktree와 구별) |
| 相依性 | dependencies | `node_modules` 등. `deps` 필드는 번역하지 않습니다 |
| 伺服器 | server | 服務器는 쓰지 않습니다 |
| 使用者 | user | 用戶는 쓰지 않습니다 |
| 預設 | default | 默認은 쓰지 않습니다 |
| 執行 | run, execute | 運行은 쓰지 않습니다 |
| 資料 | data | 數據는 쓰지 않습니다 |
| 訊息 | message | 信息는 쓰지 않습니다 |
| 快取 | cache | 緩存는 쓰지 않습니다 |
| 登入 | sign in | 登錄는 쓰지 않습니다 |
| 載入 | load | 加載는 쓰지 않습니다 |
| 呼叫 | call | 調用은 쓰지 않습니다 |
| 支援 | support | 支持는 쓰지 않습니다 |
| 建立 | create | 創建은 쓰지 않습니다 |
| 連結 | link | 鏈接는 쓰지 않습니다 |
| 最佳化 | optimize | 優化는 쓰지 않습니다 |

## 원문 그대로 두는 것

devhub, worktree, Orca, Podman, Docker, Let's Encrypt, Cloudflare, DuckDNS, MCP, Claude Code, Codex, Antigravity, plugin, skill, hook, session, agent, token, proxy(회사 프록시), HTTPS, HTTP/2, WebSocket, SSE, CLI, API, JSON, CA, DNS, TLS 같은 고유 명사와 업계에서 흔한 약어는 중국어 문서에서도 원문 그대로 둡니다.

## 피해야 할 중국 본토 용어

쓸 때 다음을 쓰지 마세요("프로젝트"의 뜻으로 쓰는 項目도): 默認, 配置, 軟件, 服務器, 端口, 進程, 信息, 運行, 視頻, 緩存, 數據, 用戶(用戶端, 즉 "클라이언트"는 대만에서 올바른 표현), 鏈接, 優化, 支持, 創建, 登錄, 加載, 調用, 그리고 간체자. `test/i18n.test.mjs`는 번체 중국어 문서와 소개 페이지를 검사하여 이 중 하나라도 나타나면 실패합니다.
