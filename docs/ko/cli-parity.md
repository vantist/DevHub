---
title: "CLI와 UI 기능 대응"
---

[← README로 돌아가기](../../README.ko.md)｜[문서 목차](README.md)｜[繁體中文](../cli-parity.md)｜[English](../en/cli-parity.md)

# CLI와 UI 기능 대응

UI와 관리 API의 모든 기능은 `devhub` CLI로 조작할 수 있으므로 agent가 devhub를 스스로 관리할 수 있습니다. 이 표가 유일한 기준(single source of truth)입니다. `test/cli-parity.test.mjs`가 `src/server/main.mjs`의 API 라우트를 분석하며, 모든 라우트는 상태 "대응됨"(CLI 명령이 실제로 존재하고 CLI 소스가 실제로 그 라우트를 호출해야 함) 또는 "제외: 이유"로 여기에 있어야 합니다. 이 표와 CLI를 갱신하지 않고 API를 추가하면 테스트가 실패합니다.

"MCP" 열은 `devhub mcp`와의 대응입니다([agent에서 사용하기](agents.md#mcp-서버) 참고): `tool action` 또는 "제외: 이유". 테스트는 `src/cli/mcp.mjs`의 도구 정의를 분석하며, 셀이 존재하지 않는 도구나 액션을 가리키거나, 대응하는 CLI 하위 명령이 맞지 않거나, CLI 명령이 표에 없거나, MCP 액션이 표에 없으면 실패합니다.

명령 사용법은 [agent에서 사용하기](agents.md) 또는 `devhub <command> --help`를 참고하세요.

| 기능 | UI에서의 위치 | API | CLI 명령 | MCP | 상태 |
|---|---|---|---|---|---|
| 서비스 시작 | 서비스 행의 "시작" | `POST /api/services/:key/start` | `devhub start <service>` | `devhub_ops start` | 대응됨 |
| 서비스 재시작 | 서비스 행의 "재시작" | `POST /api/services/:key/restart` | `devhub restart <service>` | `devhub_ops restart` | 대응됨 |
| 서비스 중지 | 서비스 행의 "중지" | `POST /api/services/:key/stop` | `devhub stop <service>` | `devhub_ops stop` | 대응됨 |
| 강제 중지 | 중지 중인 서비스 행의 "강제 중지" | `POST /api/services/:key/forcestop` | `devhub stop <service> --force` | `devhub_ops stop` | 대응됨 |
| 점유된 port 인수 | 서비스 행의 "인수" | `POST /api/services/:key/takeover` | `devhub start <service> --takeover` | `devhub_ops start` | 대응됨 |
| 다시 빌드(prestart. 컨테이너는 이미지를 다시 빌드) | 서비스 행의 "다시 빌드" | `POST /api/services/:key/rebuild` | `devhub rebuild <service>` | `devhub_ops rebuild` | 대응됨 |
| worktree 선택(시작／중지 없이) | 서비스 행, 프로젝트 행, 스택 카드의 worktree 전환 메뉴 | `POST /api/services/:key/select` | `devhub service select <service> --worktree <path>` | `devhub_service select` | 대응됨 |
| 정시 재시작 시각(추가, 삭제, 교체, 비우기. 읽기는 `service list`／`status` 또는 `service restart-at <service>`) | 서비스 편집기의 "정시 재시작" 섹션 | `PUT /api/services/:key/restart-at` | `devhub service restart-at <service> [list\|add\|remove\|set\|clear] [HH:MM ...]` | `devhub_service restart-at` | 대응됨 |
| 서비스 목록 | 서비스 매트릭스 | `GET /api/state` | `devhub service list` | `devhub_service list` | 대응됨 |
| 서비스의 전체 설정 보기 | 서비스 편집기 | `GET /api/state` | `devhub service show <service>` | `devhub_service show` (always masked; no `--reveal`) | 대응됨 |
| 환경 스냅샷(cwd, 환경 변수, envFile, 도구 버전, 준비 상태 확인) | 서비스 편집기의 "환경 스냅샷" | `GET /api/services/:key/env` | `devhub env <service>` | `devhub_observe env` | 대응됨 |
| 서비스 추가 | 서비스 편집기의 "추가" | `POST /api/services` | `devhub service add` | `devhub_service add` | 대응됨 |
| 서비스 편집 | 서비스 편집기의 "저장" | `PUT /api/services/:key` | `devhub service update <service>` | `devhub_service update` | 대응됨 |
| 서비스 삭제 | 서비스 편집기의 "삭제" | `DELETE /api/services/:key` | `devhub service delete <service> --yes` | `devhub_service delete` (needs confirm) | 대응됨 |
| 엔진의 컨테이너 목록 | 편집기의 "기존 컨테이너에서 가져오기" | `GET /api/containers` | `devhub service containers` | `devhub_service containers` | 대응됨 |
| 기존 컨테이너를 서비스로 가져오기 | 편집기의 "기존 컨테이너에서 가져오기" | `GET /api/containers`<br>`POST /api/services` | `devhub service import-container <container name>` | `devhub_service import-container` | 대응됨 |
| worktree 초기화: 설정, 서비스별 덮어쓰기, 병합된 실제 설정, worktree별 기록 보기 | 헤더의 "worktree 초기화" | `GET /api/worktree-init` | `devhub worktree-init show` | `devhub_worktree_init show` | 대응됨 |
| worktree 초기화: 자동 제안(서비스 기준. 프로젝트 하나 또는 전체, 경로만. 단일 서비스의 제안은 `serviceProposals`, 프로젝트 단위 `proposal`에는 공유 항목만) | 헤더의 "worktree 초기화", 제안 채우기 | `GET /api/worktree-init?suggest=1` | `devhub worktree-init suggest` | `devhub_worktree_init suggest` | 대응됨 |
| worktree 초기화: 프로젝트 단위 설정(`copy`, `deps`, `run`) 쓰기 또는 삭제(프로젝트 하나 또는 여러 개를 한꺼번에) | 헤더의 "worktree 초기화", 저장 | `PUT /api/worktree-init` (optional `services` writes the service level in the same call; the CLI uses `service update` for that) | `devhub worktree-init set` | `devhub_worktree_init set` | 대응됨 |
| worktree 초기화: 단일 서비스 제안(그 cwd와 envFile만. 저장하지 않은 값도 가능) | 서비스 편집기의 "worktree 초기화", 제안 채우기 | `GET /api/worktree-init/suggest?service=<key>` (or `repo` + `cwd` + `envFile`) | `devhub worktree-init suggest --service <service>` | `devhub_worktree_init suggest` (`service`) | 대응됨 |
| worktree 초기화: 서비스 단위 설정(`worktreeInit`: `copy`, `deps`, `run`) 쓰기 | 서비스 편집기의 "worktree 초기화", 저장 | `PUT /api/services/:key` | `devhub service update <service> --set 'worktreeInit={...}'` | `devhub_service update` | 대응됨 |
| worktree 초기화: 지정한 worktree에서 수동으로 다시 실행 | (UI는 아직 없음) | `POST /api/worktree-init/:repo/apply` | `devhub worktree-init apply` | `devhub_worktree_init apply` | 대응됨 |
| 프로젝트 행: 모두 시작／재시작 | 프로젝트 행의 "모두 시작"과 "모두 재시작" | `POST /api/groups/:name/start` | `devhub project start <project>`<br>`devhub project restart <project>` | `devhub_project start`<br>`devhub_project restart` | 대응됨 |
| 프로젝트 행: 모두 중지 | 프로젝트 행의 "모두 중지" | `POST /api/groups/:name/stop` | `devhub project stop <project>` | `devhub_project stop` | 대응됨 |
| 프로젝트 목록 | 프로젝트 행 | `GET /api/state` | `devhub project list` | `devhub_project list` | 대응됨 |
| repo 목록(소스, 메인 checkout, 현재 디렉터리의 repo가 저장되었는지) | 헤더의 "더보기" → "repo 목록" | `GET /api/repos` | `devhub repo list` | `devhub_repo list` | 대응됨 |
| repo를 목록에 저장(설정의 `repos`, 메인 checkout 저장) | "repo 목록"의 "목록에 저장"과 "추가" | `POST /api/repos` | `devhub repo add [경로] [--name <이름>]` | `devhub_repo add` | 대응됨 |
| 목록에서 repo 제거 | "repo 목록"의 "제거" | `DELETE /api/repos/:name` | `devhub repo remove <이름>` | `devhub_repo remove` | 대응됨 |
| 충돌 시 기존 유지 또는 전환 | 프로젝트 행과 스택 카드의 충돌 패널 | `POST /api/groups/:name/start`<br>`POST /api/stacks/:name/start` | `devhub project start <project> --keep-existing`<br>`devhub stack start <name> --switch` | `devhub_project start`<br>`devhub_stack start` | 대응됨 |
| 스택 목록과 상태 | 스택 카드 | `GET /api/state` | `devhub stack list`<br>`devhub stack show <name>` | `devhub_stack list`<br>`devhub_stack show` | 대응됨 |
| 스택: 시작／재시작 | 스택 카드의 "시작"과 "재시작" | `POST /api/stacks/:name/start` | `devhub stack start <name>`<br>`devhub stack restart <name>` | `devhub_stack start`<br>`devhub_stack restart` | 대응됨 |
| 스택: 중지 | 스택 카드의 "중지" | `POST /api/stacks/:name/stop` | `devhub stack stop <name>` | `devhub_stack stop` | 대응됨 |
| 스택 만들기(멤버 지정) | 스택 편집기 | `POST /api/stacks` | `devhub stack create <name> --members a,b` | `devhub_stack create` | 대응됨 |
| 실행 중인 서비스로 스택 만들기 | 스택 막대의 "스택으로 저장" | `POST /api/stacks` | `devhub stack create <name> --from-running` | `devhub_stack create` | 대응됨 |
| 스택 멤버와 순서 변경 | 스택 편집기 | `PUT /api/stacks/:name` | `devhub stack update <name> --members a,b` | `devhub_stack update` | 대응됨 |
| 스택 이름 변경 | 스택 편집기 | `PUT /api/stacks/:name` | `devhub stack rename <old name> <new name>` | `devhub_stack rename` | 대응됨 |
| 스택 삭제 | 스택 카드의 "삭제" | `DELETE /api/stacks/:name` | `devhub stack delete <name> --yes` | `devhub_stack delete` (needs confirm) | 대응됨 |
| 서비스 상태 개요 | 서비스 매트릭스 | `GET /api/state` | `devhub status` | `devhub_observe status` | 대응됨 |
| worktree 목록과 즉시 새로고침 | 헤더의 "worktree 새로고침" | `GET /api/state` | `devhub worktrees --refresh` | `devhub_observe worktrees` | 대응됨 |
| 한 repo의 각 worktree의 커밋하지 않은 변경과 마지막 커밋 시각 | 서비스 표와 스택 카드의 worktree 전환 메뉴 | `GET /api/worktree-details?repo=<이름>` | `devhub worktrees --repo <이름> --details` | `devhub_observe worktrees`(`details`) | 대응됨 |
| 서비스 로그(tail) | 서비스 행의 "로그" | `GET /api/logs/:key/text` | `devhub logs <service> --tail N` | `devhub_observe logs` | 대응됨 |
| 서비스 로그(follow) | 로그 서랍 | `GET /api/logs/:key` | `devhub logs <service> --follow` | 제외: MCP는 스트리밍할 수 없습니다. `since` 매개변수와 함께 `devhub_observe logs`를 폴링하세요 | 대응됨 |
| 로그 화면 지우기 | 로그 서랍의 "지우기" | — | — | — | UI 전용: 화면의 텍스트만 지울 뿐 로그 파일은 건드리지 않으므로 CLI에는 대응하는 것이 없습니다 |
| 프록시 로그(tail) | 헤더의 Proxy → "로그" | `GET /api/proxy/logs/text` | `devhub proxy logs` | `devhub_proxy logs` | 대응됨 |
| 프록시 로그(follow) | 헤더의 Proxy → "로그" | `GET /api/proxy/logs` | `devhub proxy logs --follow` | 제외: MCP는 스트리밍할 수 없습니다. `since` 매개변수와 함께 `devhub_proxy logs`를 폴링하세요 | 대응됨 |
| 감사 로그 조회와 필터링 | 헤더의 "활동 기록" | `GET /api/audit` | `devhub audit` | `devhub_observe audit` | 대응됨 |
| 서비스 claim | (claim은 agent만 가능) | `POST /api/claims` | `devhub claim <service>` | `devhub_claim claim` | 대응됨 |
| claim 이유 | 서비스 행 🔖 다음 줄, 막혔을 때의 확인 대화상자 | `POST /api/claims`의 `reason`(필수) | `devhub claim <service> --reason <텍스트>` | `devhub_claim claim`의 `reason`(필수) | 대응됨 |
| claim 연장 | (agent만) | `POST /api/claims/:key/renew` | `devhub claim renew <service>` | `devhub_claim renew` | 대응됨 |
| 내 claim 해제 | 서비스 행 또는 스택 카드 서비스 칩의 🔖 | `POST /api/claims/:key/release` | `devhub release <service>` | `devhub_claim release` | 대응됨 |
| claim 목록 | 서비스 행의 🔖 | `GET /api/claims` | `devhub claims` | `devhub_claim list` | 대응됨 |
| 다른 사람의 claim 기다리기 | (agent만. UI에는 "이 서비스는 claim되어 있음"이 표시됨) | `POST /api/claims` (the CLI re-sends by polling; no server change) | `devhub claim <service> --wait-claim 5m` | `devhub_claim claim` (`waitClaim`, max 5 minutes) | 대응됨 |
| 다른 사람의 claim 수동 해제 | 서비스 행 또는 스택 카드 서비스 칩의 🔖(두 번 클릭) | `POST /api/claims/:key/release` | `devhub release <service> --override --yes` | `devhub_claim release` (`override`, needs confirm) | 대응됨 |
| worktree 잠금 | worktree 옆 자물쇠, 머리글 "워크스페이스 잠금" | `POST /api/locks` | `devhub lock <경로> --reason <텍스트>` | `devhub_lock lock` | 대응됨 |
| worktree 잠금 해제(남의 잠금은 덮어쓰기 지정) | 머리글 "워크스페이스 잠금"(두 번 클릭) | `POST /api/locks/release` | `devhub unlock <경로> [--override]` | `devhub_lock unlock` | 대응됨 |
| 잠긴 worktree와 고정 경로 경고 | 머리글 "워크스페이스 잠금" | `GET /api/locks` | `devhub locks` | `devhub_lock list` | 대응됨 |
| 설정 패널의 경로 선택(env 파일, 직접 준비한 인증서 파일, 인증서 디렉터리) | 설정 패널의 env 파일, 인증서 파일, 키 파일, 인증서 디렉터리 필드 옆 "선택…" | `POST /api/tls/pick-file` | — | — | 제외: devhub 서버가 실행 중인 컴퓨터에서 네이티브 파일 대화상자를 여는 것이므로 그 컴퓨터 앞에 앉은 사람에게만 의미가 있습니다. agent와 CLI는 `devhub tls apply --set cfEnvFile=…`(또는 `duckdnsEnvFile=…`)을 쓰고 `devhub tls show`가 현재 경로를 출력합니다 |
| 프로젝트 안의 경로 선택(폴더 또는 파일) | 서비스 편집기(작업 디렉터리, envFile, copy, prestart 단계, compose 파일, 빌드 컨텍스트)와 worktree 초기화 페이지(copy, deps 디렉터리)의 필드 옆 "선택…" | `POST /api/pick-path` | — | — | 제외: devhub 서버가 실행 중인 컴퓨터에서 네이티브 대화상자를 여는 것이므로 그 컴퓨터 앞에 앉은 사람에게만 의미가 있습니다. 프로젝트에서 선택된 worktree(또는 메인 checkout)의 루트에서 시작하고 프로젝트 밖은 거부하며 결과를 각 필드가 기대하는 상대 경로로 변환합니다. agent와 CLI는 `devhub service update --set cwd=…`, `devhub worktree-init set` 등으로 경로를 직접 씁니다 |
| token 파일, 인증서 파일, 인증서 디렉터리를 파일 관리자에서 보기 | 설정 패널의 token 레이블, 직접 준비한 인증서 파일, 인증서 디렉터리의 경로 링크 | `POST /api/tls/reveal` | — | — | 제외: 사용자의 데스크톱에서 Finder／탐색기를 여는 것은 UI에서만 유용합니다. agent는 `devhub tls show`에서 경로를 얻을 수 있습니다 |
| claim을 덮어쓰고 계속하기 | claim되어 있을 때의 확인 대화상자 | — (the `overrideClaim` flag of start／restart／stop) | — | — | 제외: `overrideClaim`은 UI(실행 주체가 ui)만 쓸 수 있습니다. agent는 항상 거부되며 이는 테스트로 고정된 의도적인 보안 규칙입니다. 다른 사람이 claim한 서비스를 조작하려면 agent는 `release --override --yes`로 먼저 해제한 뒤 조작하며 감사 기록이 남습니다 |
| 프록시 상태 | 헤더의 Proxy 알약 | `GET /api/state` | `devhub proxy status` | `devhub_proxy status` | 대응됨 |
| 443／80 다시 바인딩 | Proxy → "다시 바인딩" | `POST /api/proxy/rebind` | `devhub proxy rebind` | `devhub_proxy rebind` | 대응됨 |
| 인증서 갱신 | 인증서 → "갱신" | `POST /api/proxy/renew` | `devhub proxy renew --yes` | `devhub_proxy renew` (needs confirm) | 대응됨 |
| 프록시와 인증서 설정 보기 | 설정 패널 | `GET /api/tls` | `devhub tls show` | `devhub_tls show` | 대응됨 |
| 연결 테스트 | 설정 패널의 "연결 테스트"("A 레코드 지금 설정" 포함) | `POST /api/tls/test` | `devhub tls test` (`--set-ip --yes` = "Set A record now") | `devhub_tls test` (`setIp` + `confirm`) | 대응됨 |
| 설정 적용, token 쓰기 또는 지우기 | 설정 패널의 "적용"과 "token 지우기" | `POST /api/tls/apply` | `devhub tls apply --yes` | `devhub_tls apply` (needs confirm; no token, the user enters it in the UI) | 대응됨 |
| 로컬 루트 CA 경로와 신뢰 방법 보기 | 설정 패널(인증서 모드가 로컬 CA일 때) | `GET /api/ca` | `devhub ca path`, `devhub ca trust` | `devhub_ca path`<br>`devhub_ca trust` | 대응됨 |
| Podman machine 상태 | 헤더의 Machine 알약 | `GET /api/state` | `devhub machine status` | `devhub_machine status` | 대응됨 |
| Podman machine 시작 | Machine → "시작" | `POST /api/machine/start` | `devhub machine start` | `devhub_machine start` | 대응됨 |
| Podman machine 중지 | Machine → "중지" | `POST /api/machine/stop` | `devhub machine stop --yes` | `devhub_machine stop` (needs confirm) | 대응됨 |
| devhub 서버 정보 | (없음. CLI가 인스턴스를 식별하기 위한 것) | `GET /api/server` | `devhub server status` | `devhub_server status` | 대응됨 |
| 새 버전 확인 상태, 새 소식, 즉시 확인 | 헤더의 버전 태그, "새 버전" 알약(각 버전의 변경 사항 포함), "더보기 → 새 버전 확인" | `GET /api/update`, `POST /api/update/check` | `devhub plugin check` | `devhub_plugin check` | 제외: CLI는 같은 `refreshCheck`를 직접 호출하며(캐시 파일 공유) 서버가 실행 중일 필요가 없습니다. API는 페이지가 백그라운드 확인 결과를 읽기 위한 것일 뿐입니다 |
| 프록시 도메인의 관리 UI 진입 스위치 | 설정 패널의 "프록시 도메인(/devhub/)으로 관리 UI 열기 허용" | `POST /api/server/settings` | `devhub server proxy-admin on` | `devhub_server autostart` | 제외: CLI는 설정의 `server.adminViaProxy`를 직접 쓰므로(UI와 같은 필드) 서버가 실행 중이 아니어도 동작하며 이 API를 거치지 않습니다 |
| 각 agent에 설치된 devhub plugin 목록 | 새 버전 알약과 버전 태그 팝오버의 "설치된 plugin" | `GET /api/plugins` | `devhub plugin list` | `devhub_plugin list` | 대응됨 |
| plugin을 대신 업데이트하고 재시작 | 새 버전 알약의 "업데이트 후 재시작"(먼저 확인, 이어서 진행 상황과 출력 요약) | `POST /api/plugins/update` | `devhub plugin update --yes` (`--all` updates every outdated one) | `devhub_plugin update` (needs confirm) | 대응됨 |
| 자동 시작 스위치 | 설정 패널의 "devhub 자동 시작" | `POST /api/server/autostart` | `devhub server autostart on` | `devhub_server proxy-admin` | 제외: CLI는 설정의 `server.autoStart`를 직접 쓰므로(UI와 같은 필드) 서버가 실행 중이 아니어도 동작하며 이 API를 거치지 않습니다 |
| devhub 서버 시작과 중지 | (없음. UI 자체가 서버에 의존하므로) | — | `devhub server start`<br>`devhub server stop` | `devhub_server start`<br>`devhub_server stop` | CLI 전용: 관리 API를 거치지 않으며 서버가 실행 중이 아니어도 동작합니다 |
| devhub 서버 재시작 | 헤더의 "서버 재시작 필요" 알약 → "devhub 서버 지금 재시작" | `POST /api/server/restart` | `devhub server restart` | `devhub_server restart` (needs confirm) | 제외: CLI는 서버를 로컬에서 중지하고 시작하며 실행 중이 아니어도 동작하므로 이 API를 거치지 않습니다. API는 UI 전용이며 서버가 독립 프로세스를 띄워 같은 `devhub server restart`를 실행합니다 |
| AI 제안: 상태, 감지된 agent CLI와 동의 | 설정 패널 "AI 제안" | `GET /api/ai` | `devhub ai status` | `devhub_ai status` | 대응됨 |
| AI 제안: 켜기/끄기, agent 전환, 동의와 철회 | 설정 패널 "AI 제안"(켜거나 동의하지 않은 agent로 전환할 때 동의 안내 표시) | `POST /api/ai/settings` | `devhub ai enable`<br>`devhub ai disable`<br>`devhub ai revoke` | `devhub_ai enable`(confirm 필요)<br>`devhub_ai disable`<br>`devhub_ai revoke` | 대응됨 |
| AI 제안: 질문과 취소 | 오른쪽 아래 ✦ 대화 패널(이어서 질문 가능), 서비스 행, 스택 카드, 서비스 편집기, 스택 편집기, 설정 패널 옆의 ✦ | `POST /api/ai/ask`, `POST /api/ai/cancel` | `devhub ai ask --yes`(`--history`로 이어서 질문, Ctrl-C로 취소) | `devhub_ai ask`(confirm 필요, `history`로 이어서 질문) | 대응됨 |
| Claude Code plugin 자동 업데이트 보기와 설정 | (없음) | — | `devhub plugin autoupdate` | `devhub_plugin autoupdate`(`on`／`off`는 사용자가 명시했을 때만) | CLI 전용: 사용자의 Claude Code `settings.json`을 직접 편집하며 관리 API를 거치지 않습니다 |
| 관리 API의 선택적 token | (없음. 설정 패널은 프록시 진입만 전환) | — | `devhub server token` | 제외: token과 로그인 URL이 출력에 나타나 대화 기록에 남기 때문입니다. CLI에서만 조작합니다 | CLI 전용: 설정과 `admin.token`을 직접 편집하며 관리 API를 거치지 않습니다 |
| 설정 파일 경로 | 페이지 상단의 설정 파일 안내 | `GET /api/state` | `devhub config path` | `devhub_config path` | 대응됨 |
| 현재 설정 내보내기(비밀 정보 제외) | (없음) | `GET /api/config` | `devhub config export` | `devhub_config export` | 대응됨 |
| 프로젝트 행 펼치기／접기, 팝오버, 편집기에서 끌어서 순서 바꾸기, 라이트／다크 테마 | 페이지 전체 | — | — | — | UI 전용: 서버 상태가 없는 순수한 화면 동작입니다. 스택 멤버 순서에는 `stack update --members`를 쓰세요 |

## 제외 항목과 의도적인 차이

- **로그 화면 지우기**와 **claim을 덮어쓰고 계속하기**: 이유는 위 표를 참고하세요.
- DNS token은 주로 사용자가 UI에서 입력합니다. CLI의 `--token-stdin`과 `--token-file`은 사용자가 자기 터미널에서 실행하기 위한 대안이며(agent가 사용자를 대신해 실행하지 않습니다) 명령줄 인자로는 받지 않고 출력하지도 않습니다. 셸 기록과 프로세스 목록에 남지 않도록 하기 위해서입니다.
- `--yes`가 필요한 작업: 서비스와 스택 삭제, 인증서 갱신, TLS 설정 적용, Podman machine 중지, 다른 사람의 claim 덮어쓰기. 비대화형 모드에서는 `--yes`가 없으면 항상 거부되며(exit 8), 대화형 터미널에서는 확인을 요청합니다.
- **의도적으로 MCP에 넣지 않은 것**:
  - token 쓰기(`tls apply`의 `--token-stdin`, `--token-file`, `--clear-token`과 `server token` 전체): token과 로그인 URL은 대화 기록에 남으면 안 됩니다. DNS token은 사용자가 UI에서 입력하며 `server token`은 CLI 전용입니다.
  - `logs --follow`와 `proxy logs --follow`: MCP 도구 호출은 스트리밍할 수 없습니다. 대신 `since` 매개변수로 폴링하세요(마지막 줄의 시각을 기록해 두고 다시 조회).
  - `service show --reveal`: MCP는 env와 비밀 값을 항상 마스킹합니다(결과가 대화 기록에 들어갑니다). 현재 규칙을 유지합니다.
  - `--file`(로컬 파일 읽기): 대신 `json` 매개변수로 JSON 객체를 전달하세요. `server restart --force-older`(다운그레이드)는 CLI 전용입니다.
- MCP의 `--yes`: CLI에서 `--yes`가 필요한 작업(서비스와 스택 삭제, `proxy renew`, `tls apply`, `machine stop`, `release --override`)과 `--switch`, `server restart`는 MCP에서 `confirm: true`가 필요합니다. 없으면 호출이 실패하며(`needsConfirm: true`, `exitCode: 8`) CLI는 호출되지 않습니다. 호출하기 전에 사용자의 명시적인 동의를 받으세요.
