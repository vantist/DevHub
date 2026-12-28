---
title: "agent에서 사용하기"
---

[← README로 돌아가기](../../README.ko.md)｜[문서 목차](README.md)｜[繁體中文](../agents.md)｜[English](../en/agents.md)

# agent에서 사용하기

Claude Code나 Codex 같은 agent는 구현 중에 테스트를 위해 서버를 재시작해야 할 때 UI 조작을 사람에게 부탁하지 않고 `devhub` CLI를 직접 호출합니다. CLI는 관리 API의 얇은 클라이언트일 뿐이며(의존성 없음, 로컬 연결만), 검증과 충돌 보호는 모두 서버에 있습니다.

목차: [agent plugin으로 설치하기](#agent-plugin으로-설치하기)・[이전 소스에서 마이그레이션](#이전-소스에서-마이그레이션)・[자동 업데이트](#자동-업데이트)・[업데이트 후 재시작이 필요한가요?](#업데이트-후-재시작이-필요한가요)・[서버 시작과 자동 시작](#서버-시작과-자동-시작)・[CLI와 skill 설치하기(plugin을 쓰지 않을 때)](#cli와-skill-설치하기plugin을-쓰지-않을-때)・[자주 쓰는 명령](#자주-쓰는-명령)・[사용자의 동의가 필요한 작업](#사용자의-동의가-필요한-작업)・[서비스 지정](#서비스-지정)・[종료 코드](#종료-코드)・[내 worktree에서 검증하기(agent용)](#내-worktree에서-검증하기agent용)・[devhub에 아직 없는 프로젝트 추가하기(agent용)](#devhub에-아직-없는-프로젝트-추가하기agent용)・[정시 재시작(agent용)](#정시-재시작agent용)・[claim](#claim)・[관리 API token과 프록시 진입점](#관리-api-token과-프록시-진입점)・[감사](#감사)・[MCP 서버](#mcp-서버)

## agent plugin으로 설치하기

권장: repo에서 설치합니다. skill과 CLI가 함께 설치되므로 `npm link`가 필요 없습니다. repo는 GitHub에 공개되어 있습니다.

명령 한 번으로 설치: `npx @vantist/devhub install`은 PATH에서 `claude`, `codex`, `agy`를 찾아, 찾은 각 agent에 아래 표의 설치 명령을 실행하고 찾지 못한 것은 건너뜁니다. `--claude`／`--codex`／`--agy`로 대상 agent를 지정하고, `--dry-run`은 명령만 보여 주며, `update`, `uninstall`은 표의 업데이트·제거 명령을 실행합니다. agent 설정 파일은 전혀 읽거나 쓰지 않고 공식 명령을 대신 실행할 뿐입니다. 소스는 [`packages/installer/`](https://github.com/vantist/DevHub/tree/main/packages/installer)에 있으며, plugin과 같은 버전으로 npm provenance와 함께 배포됩니다.

| | Claude Code | Codex | Antigravity |
|---|---|---|---|
| 설치 | `claude plugin marketplace add vantist/DevHub`<br>`claude plugin install devhub@devhub` | `codex plugin marketplace add vantist/DevHub`<br>`codex plugin add devhub@devhub` | `agy plugin install https://github.com/vantist/DevHub` |
| 업데이트 | `claude plugin marketplace update devhub`<br>`claude plugin update devhub@devhub` | `codex plugin marketplace upgrade devhub`<br>`codex plugin add devhub@devhub`(새 버전을 적용하려면 다시 설치) | 같은 설치 명령을 다시 실행 |
| 제거 | `claude plugin uninstall devhub@devhub`<br>`claude plugin marketplace remove devhub` | `codex plugin remove devhub@devhub`<br>`codex plugin marketplace remove devhub` | `agy plugin uninstall devhub` |

- `owner/repo` 약식 표기는 항상 github.com을 가리킵니다. 브랜치나 태그를 고정하려면 `vantist/DevHub#<ref>`(Claude Code) 또는 `vantist/DevHub@<ref>`(Codex)를 씁니다.
- Claude Code에서는 세션 안에서 `/plugin marketplace add vantist/DevHub`와 `/plugin install devhub@devhub`도 쓸 수 있습니다.
- Antigravity CLI는 GitHub URL을 직접 clone하며 Release에서 설치하지 않습니다. `agy plugin install <로컬 디렉터리>`도 됩니다.
- Claude Code 세션 안에서의 설치와 업데이트는 HTTPS로 이루어집니다. GitHub SSH key가 없어서 실패하면 `CLAUDE_CODE_PLUGIN_PREFER_HTTPS=1`을 설정하세요.
- 설치 후 agent는 `devhub` skill을 자동으로 인식합니다. Claude Code에서는 추가로 `/devhub:restart`, `/devhub:status`, `/devhub:logs`, `/devhub:start`, `/devhub:stop`, `/devhub:update` 명령과 SessionStart 힌트도 쓸 수 있습니다(기본적으로 devhub가 실행 중인지만 알려 주고 아무것도 시작하지 않습니다. 자동 시작을 켠 경우에만 시작합니다. 다음 절 참고). Antigravity는 명령을 skill로 변환하며 SessionStart 힌트도 있습니다(아래 표 참고).
- plugin에는 CLI(`bin/devhub.mjs`, 의존성 없음, Node만 필요)가 들어 있으며 plugin에서 호출할 때는 항상 plugin 자신의 사본을 씁니다. Claude Code의 명령과 skill은 `node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs"`를 실행합니다. 그 변수가 없는 Codex와 Antigravity는 skill 디렉터리 기준으로 `../../bin/devhub.mjs`를 씁니다. clone에서 수동으로 쓸 때만 전역 `devhub`를 씁니다.
- 플랫폼별 설정 파일: `.claude-plugin/`과 `.mcp.json`(Claude Code), 루트의 `plugin.json`과 `mcp.json`, `.codex-plugin/`과 `.agents/plugins/`(Codex), `.antigravity-plugin/`, `mcp_config.json`, `hooks.json`(Antigravity). skill과 명령은 하나뿐이며(`skills/`, `commands/`) 세 곳이 공유합니다. 버전은 `package.json`이 기준이며 테스트가 다섯 설정 파일의 버전 일치를 확인합니다.

| 설치 후 자동 로드되는 것 | Claude Code | Codex | Antigravity |
|---|---|---|---|
| skill | ✔ | ✔ | ✔ |
| MCP 서버 | ✔ `.mcp.json` | ✔ 루트의 `mcp.json` | ✔ `mcp_config.json` |
| SessionStart 힌트 | ✔ `hooks/hooks.json` | ✘ | ✔ 루트의 `hooks.json` |
| `/devhub:*` 명령 | ✔ | ✘(skill이 대신함) | skill로 변환 |

- 세 곳 모두 MCP를 수동으로 등록할 필요가 없고 `codex mcp add`나 `agy mcp add`도 필요 없습니다. 실기기로 확인함: Codex 0.172.0(분리된 `CODEX_HOME`, app-server로 skill과 MCP 상태 확인), Antigravity 1.5.16(설치 후 세션을 열어 SessionStart 힌트를 실제로 받고 MCP 도구 13개를 로드).
- **Codex**: MCP에는 루트의 `plugin.json`([Agent Plugins](https://agent-plugins.org) 형식. Codex 전용 설정은 `extensions.com.openai` 아래)과 루트의 `mcp.json`이 필요하며, 이것으로 경로가 확장됩니다(`${PLUGIN_ROOT}`). 예전 `.codex-plugin/plugin.json`과 `.mcp.json` 조합은 변수를 전혀 확장하지 않아(`${CLAUDE_PLUGIN_ROOT}`도 마찬가지) 서버가 시작에 실패합니다. 이 형식은 Codex 0.147.0 무렵부터 지원됩니다. 그보다 오래된 Codex는 `.codex-plugin/plugin.json`만 읽습니다(대체용으로 남겨 두었고 두 파일의 내용이 일치하는지는 테스트가 보장합니다). skill은 쓸 수 있지만 MCP는 수동으로 등록해야 합니다: `codex mcp add devhub -- node <plugin 디렉터리>/bin/devhub.mjs mcp`. Agent Plugins 형식은 hook을 로드하지 않으므로 Codex에는 SessionStart 힌트가 없습니다(Codex의 plugin hook은 어차피 사용자가 하나씩 검토하고 신뢰해야 합니다).
- **Antigravity**: `mcp_config.json`(`${PLUGIN_ROOT}`)과 루트의 `hooks.json`을 읽습니다(SessionStart hook은 JSON을 출력해야 하므로 명령에 `--agy`가 붙습니다). `.antigravity-plugin/plugin.json`이 루트의 `plugin.json`보다 우선하며 후자는 안전하게 무시됩니다. `agy plugin validate`가 `.mcp.json`, `mcp.json`, `hooks/hooks.json`, `commands/`에 대해 내는 "never loaded" 경고는 예상된 것입니다(그 파일들은 다른 agent용입니다).
- Codex와 Antigravity는 MCP 서버를 프로젝트 디렉터리가 아니라 plugin 디렉터리를 cwd로 시작합니다. `here`를 쓸 때는 `cwd` 매개변수를 전달하세요([MCP 서버](#mcp-서버) 참고).

### Orca plugin

[Orca](https://github.com/stablyai/orca) 안에서 쓰는 또 다른 설치 방법입니다. 오른쪽 사이드바에서 서비스와 스택을 보고, 상태 표시줄에서 관리 UI를 열며, Orca가 시작한 agent는 devhub MCP 도구를 받습니다. Orca 1.4.276 이상과 Node.js 20 이상이 필요하며, Settings → Plugins에서 plugin 기능을 먼저 켜야 합니다. 위의 agent plugin 세 가지에는 영향이 없으므로 함께 설치할 수 있습니다.

| 작업 | 명령(Linux에서는 `orca` 대신 `orca-ide`) |
|---|---|
| 설치 | `orca plugin install vantist/DevHub` |
| 업데이트 | `orca plugin update vantist.devhub` |
| 제거 | `orca plugin uninstall vantist.devhub` |

- `npx @vantist/devhub install --orca`도 같은 작업을 합니다(`--orca`가 없으면 설치 도구는 Orca를 건드리지 않습니다).
- 설치할 때 Orca가 권한 목록을 보여 주고 승인을 요청합니다. plugin은 내 계정으로 코드를 실행하고, 데스크톱 알림을 표시하고, workspace와 agent 상태를 읽고, agent를 시작하고, 터미널에 입력합니다. 확인한 뒤 출력된 `--approve` 명령을 실행하거나, 웹 UI에서 설치하고 화면에서 승인하세요(아래 "Orca 권한 승인"). 새 권한을 요구하는 업데이트는 다시 승인해야 합니다.
- **사이드바 panel**: 맨 위 "처리 필요"에는 비정상이거나 시작에 실패한 서비스와 devhub 새 버전이 표시됩니다. "서비스" 탭에서는 상태, 포트, URL, worktree, 의존, 예약, 환경 변수(비밀 값은 가림), 로그를, "스택" 탭에서는 스택과 프로젝트를 봅니다. "Proxy" 탭에서는 도메인, 인증서 만료, 수신 상태, 라우트를, "활동" 탭에서는 알림 타임라인(Orca 실행 중에만 메모리에 보관)과 감사 기록을, "시스템" 탭에서는 버전, 자동 시작, 시작 시 복원, AI 제안, 컨테이너 엔진, 저장소와 worktree 초기화를 봅니다. 언어와 라이트/다크는 Orca를 따릅니다.
- **panel 버튼**: 서비스 시작·중지·재시작과 devhub 업데이트 확인은 위험이 낮아 plugin이 직접 실행합니다(`devhub start`／`stop`／`restart <서비스>`, `devhub plugin check`와 같고, 감사 기록의 실행자는 `orca-panel`입니다). 진행 상황과 결과(실패 시 원인 포함)는 사이드바 맨 위에 표시되며, 성공은 몇 초 뒤 사라지고 실패는 "닫기"를 누를 때까지 남습니다. plugin은 이 동작과 기존 서비스 이름만 받습니다. 그 밖의 버튼(설정 변경, 예약, 스택, Proxy, TLS, 켜기／끄기 등)은 아무것도 실행하지 않고 현재 workspace의 agent 입력란에 요청을 입력할 뿐이며, 확인하고 Enter를 누르는 것은 사용자입니다. 사용할 수 있는 agent가 없으면 새로 열고, agent가 질문이나 확인 화면에서 기다리는 동안에는 입력하지 않습니다. 터미널에서 실행 중이고 이미 요청을 한 번 받은 agent에만 입력할 수 있으며, 네이티브 채팅 agent에는 입력할 수 없습니다.
- **MCP**: plugin은 `devhub`라는 MCP server를 제공합니다(`PATH`에 `node` 필요). Orca의 Settings → MCP servers에 표시됩니다.
- **상태 표시줄**: 초록은 실행 중, 회색은 중지됨, 노랑은 새 버전을 적용하려면 재시작 필요, 빨강은 관리 UI 포트를 다른 프로그램이 사용 중이라는 뜻입니다. 클릭하면 필요할 때 서버를 시작하고 관리 UI를 엽니다. Orca 탭을 열 수 없으면 시스템 브라우저를 사용합니다.
- **명령 팔레트**(이름은 번체 중국어입니다): `devhub: 開啟管理介面`(열기), `devhub: 啟動`(시작), `devhub: 停止`(중지), `devhub: 重新啟動`(재시작). 중지와 재시작은 devhub 서버에만 적용되며 관리 중인 서비스에는 영향이 없습니다.
- **자동 시작**: `devhub server autostart on` 설정을 따릅니다(기본값은 꺼짐). 켜 두면 Orca가 시작되거나 plugin을 활성화할 때 devhub도 시작합니다.
- 관리 API 토큰을 켠 경우 처음에는 터미널에서 `devhub server token url`을 실행해 로그인하세요. plugin은 토큰을 URL에 넣지 않습니다.
- Orca plugin에는 skill이 없습니다. skill, `/devhub:*` 명령, SessionStart 안내가 필요하면 위의 agent plugin을 설치하세요.
- 실제 Linux와 Windows 장비에서는 아직 검증하지 않았습니다.

### 이전 소스에서 마이그레이션

0.6.x까지는 plugin을 비공개 GitLab에서 설치했으며 그곳은 더 이상 업데이트되지 않습니다. 0.6.x의 버전 확인은 새 릴리스에 닿지 못하고 알림도 표시하지 않습니다. 그곳에서 설치했다면 GitHub로 바꾸세요. 설정, 서비스, 감사 로그(`~/.config/devhub`)는 영향을 받지 않습니다.

```sh
# Claude Code: 재시작 후 적용
claude plugin marketplace remove devhub
claude plugin marketplace add vantist/DevHub
claude plugin install devhub@devhub

# Codex
codex plugin marketplace remove devhub
codex plugin marketplace add vantist/DevHub
codex plugin add devhub@devhub

# Antigravity: 다시 설치하기만 하면 됩니다
agy plugin install https://github.com/vantist/DevHub
```

- 0.7.0부터 `devhub plugin check`와 SessionStart hook은 Claude Code의 `settings.json`(`extraKnownMarketplaces.devhub`)과 `plugins/known_marketplaces.json`에 등록된 소스를 확인합니다. 소스가 `vantist/DevHub`가 아니면(로컬 디렉터리는 제외) 위의 Claude Code 명령을 덧붙입니다. 원격에 연결할 수 없을 때도 마찬가지입니다.
- `autoUpdate`를 켠 적이 있다면 `settings.json`의 `extraKnownMarketplaces.devhub`에 이전 소스가 남아 있습니다. 마이그레이션 후 `devhub plugin autoupdate on`(또는 `off`)을 한 번 더 실행하면 이전 소스가 `vantist/DevHub`로 바뀌고 나머지 설정은 유지됩니다.

### 자동 업데이트

| | 방법 |
|---|---|
| Claude Code | 서드파티 마켓플레이스는 기본적으로 자동 업데이트**되지 않으며** `marketplace.json`으로 기본값을 켤 수도 없습니다. Claude Code에서 `/devhub:update`(`devhub plugin autoupdate on`과 `plugin check`에 해당)를 실행하면 이후 Claude Code를 시작할 때 백그라운드에서 업데이트되며 **재시작 후 적용**됩니다 |
| Codex | git 기반 마켓플레이스는 Codex를 시작할 때 자동으로 업그레이드됩니다(켜고 끄는 설정은 없음). 지금 바로 업데이트하려면 위 표의 명령을 쓰세요 |
| Antigravity | 자동 업데이트가 없습니다. `agy plugin install https://github.com/vantist/DevHub`를 다시 실행하세요 |

```sh
# plugin만 쓰는 사용자에게는 전역 devhub가 없습니다: /devhub:update 또는 node "<plugin 디렉터리>/bin/devhub.mjs" plugin ... 을 쓰세요
devhub plugin autoupdate on [--dry-run]   # ~/.claude/settings.json에 기록합니다(CLAUDE_CONFIG_DIR이 있으면 그것을 사용)
devhub plugin autoupdate                  # 현재 상태를 표시합니다. off는 명시적으로 false로 기록됩니다
devhub plugin check                       # 원격과 로컬 버전을 지금 비교합니다. 실패하면 이유를 표시하고 더 새로운 각 버전의 변경 요약을 나열합니다
devhub plugin check --lang en            # 변경 내용을 영어로(기본은 번체 중국어). --json의 changes에는 전체 본문이 들어 있습니다
```

- `autoupdate on`은 멱등입니다. 이미 설정되어 있으면 아무것도 쓰지 않습니다. 쓰기 전에 원본을 `settings.json.devhub-bak-<시각>`으로 백업합니다. 건드리는 것은 `extraKnownMarketplaces.devhub.autoUpdate`뿐이며 다른 설정, 기존 `source`, 들여쓰기는 유지됩니다. 파일이 유효한 JSON이 아니면 덮어쓰지 않고 중단합니다. devhub CLI가 없다면(한 번도 시작하지 않았다면) `extraKnownMarketplaces.devhub`에 `"autoUpdate": true`를 직접 추가할 수 있습니다.
- 업데이트는 `.claude-plugin/plugin.json`의 `version`으로 판단합니다. 버전이 바뀌지 않았다면 아무것도 업데이트되지 않습니다(확인됨: 버전을 올리지 않고 내용만 바꾸면 `plugin update`가 already at the latest version이라고 보고합니다). 그래서 릴리스할 때마다 버전을 올려야 합니다. [릴리스와 버전 관리](development.md#릴리스와-버전-관리)를 참고하세요.
- **새 버전 알림**: SessionStart hook이 원격 `main`의 plugin 버전과 로컬 버전을 비교하고, 새 버전이 있으면 agent에게 업데이트 명령을 알려 주도록 요청합니다. **알리기만 하고 자동으로 아무것도 바꾸지 않습니다**. 버전 파일은 `raw.githubusercontent.com`에서 `fetch`로 읽습니다(`.claude-plugin/plugin.json`과 `package.json`, git 불필요). 그것이 실패할 때(오프라인, 프록시 차단)에만 git shallow fetch로 대체합니다. hook은 캐시만 읽으며(네트워크 접근은 한 시간에 최대 한 번, 백그라운드, 15초 타임아웃) 새 버전 알림은 다음 세션에 나타납니다. git clone(개발자)은 확인하지 않습니다. `DEVHUB_NO_UPDATE_CHECK=1`로 끌 수 있습니다.
- **관리 UI도 알립니다**: devhub 서버가 백그라운드에서 확인하며(hook과 캐시와 한 시간 스로틀을 공유) 헤더에 "새 버전 x.y.z" 알약이 나타납니다(팝오버에는 설치된 버전 디렉터리 또는 백그라운드 확인 캐시의 CHANGELOG에서 읽은 각 버전의 변경 내용이 나열되며, 실행 중인 버전은 제목 옆에 태그로 항상 표시됩니다). 팝오버는 설치 방식에 맞는 절차를 설명합니다(plugin: `/devhub:update` 또는 업데이트 명령, 그다음 Claude Code를 재시작한 뒤 팝오버가 코어 변경을 알린 경우에만 `devhub server restart`. clone: `git pull`, 마찬가지). "지금 확인"도 있습니다(같은 확인은 10초 안에는 네트워크에 다시 접근하지 않습니다). 연속 3번 실패해야만 눈에 띄지 않는 "버전 확인 실패"가 이유와 함께 표시됩니다(URL 안의 자격 증명은 마스킹). `GET /api/update`와 `POST /api/update/check`가 데이터를 제공합니다. `DEVHUB_NO_UPDATE_CHECK=1`이면 페이지도 확인하지 않습니다. hook과 달리 clone도 확인합니다. ![새 버전 알약](../images/en/update-pill.png)
- 백그라운드 업데이트 실패는 **알리지 않습니다**(흔한 원인: GitHub에 연결할 수 없음(네트워크 또는 프록시), 환경 변수 `DISABLE_AUTOUPDATER`나 `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`가 설정됨. 둘 다 plugin 자동 업데이트도 함께 끕니다). 원격 확인이 한 번 오프라인으로 실패해도 방해하지 않으며, 연속 3번 실패하면 hook이 이유를 알려 줍니다. 언제든 `devhub plugin check`로 실제 오류를 볼 수 있습니다.
- 업데이트 후 devhub가 이미 실행 중이라면: UI, CLI, MCP, hook, skill만 바뀐 업데이트는 **재시작이 필요 없고** 코어가 바뀐 경우에만 `devhub server restart`가 필요합니다(SessionStart 힌트와 관리 UI 알약이 명확히 알려 줍니다. [업데이트 후 재시작이 필요한가요?](#업데이트-후-재시작이-필요한가요) 참고).

### 관리 UI에서 plugin 업데이트하기

"새 버전 x.y.z" 알약의 팝오버에는 이 컴퓨터의 각 agent에 설치된 devhub(Claude Code, Codex, Antigravity, devhub가 git clone에서 실행 중이면 그 clone)가 나열됩니다. 버전, "서버가 사용 중"인지(현재 이 devhub 서버가 어느 plugin 디렉터리에서 시작되었는지), "오래됨"인지가 표시됩니다. Antigravity는 자동 업데이트가 없어 오래된 버전에 머무는 경우가 많으므로 여기에도 나타납니다. 헤더의 버전 태그 팝오버에도 같은 목록이 있습니다.

1. 오래되었고 업데이트 명령을 찾은 agent는 기본으로 체크됩니다. "업데이트 후 재시작"을 누르세요(서버가 쓰는 소스가 체크되지 않았다면 버튼은 "선택 항목 업데이트"입니다).
2. 페이지가 먼저 확인을 요청하며 실행할 명령을 나열합니다. 확인하면 각 단계의 진행 상황과 출력 요약이 표시됩니다.
3. 서버가 쓰는 소스의 업데이트가 끝나고 새 버전이 준비되면 기존의 "devhub 서버 지금 재시작" 확인으로 바로 이어집니다(devhub만 재시작하며 관리 중인 서비스는 영향을 받지 않습니다). 소스가 바뀌지 않았다면 재시작은 필요 없고 페이지를 새로고침하면 됩니다.

| agent | 대신 실행하는 명령 |
|---|---|
| Claude Code | `claude plugin marketplace update devhub`, `claude plugin update devhub@devhub` |
| Codex | `codex plugin marketplace upgrade devhub`, `codex plugin add devhub@devhub` |
| Antigravity | `agy plugin install https://github.com/vantist/DevHub`(설치를 그 자리에서 교체) |
| Orca | `orca plugin update vantist.devhub`(새 권한이 필요하면 "승인 대기"로 표시됩니다. 아래 "Orca 권한 승인") |
| git clone | `git -C <clone 디렉터리> pull --ff-only`(로컬 변경이 있어 fast-forward할 수 없으면 이유와 함께 실패합니다. 병합하거나 덮어쓰지 않습니다) |

- 명령은 절대 경로로 찾습니다(PATH와 흔한 설치 위치). Claude 앱만 설치되어 있어 `claude` 명령이 없으면 그 행에 "Claude 앱에서 `/plugin`으로 업데이트"라고 표시됩니다. `codex`, `agy`, `git`이 없으면 직접 실행할 명령을 나열합니다.
- **어떤 agent의 설정 파일도 수정하지 않고 권한 상승도 하지 않습니다**. 체크한 agent만 업데이트하며 업데이트 작업은 한 번에 하나만 실행됩니다.
- 각 agent는 독립적입니다. 하나가 실패해도 다른 것에는 영향이 없습니다. 실패하면 이유(종료 코드 또는 180초 타임아웃), 출력 요약, 수동 절차가 표시되며 잠금이 남지 않습니다. 명령은 성공했지만 버전이 그대로이면(소스에 아직 새 버전이 없음) 그렇다고 명시합니다.
- 다른 관리 작업과 마찬가지로 로컬 출처만 받으며(token이 켜져 있으면 token도 필요) 감사 로그에 기록됩니다(`plugin.update`, 각 agent의 결과 포함).
- CLI와 MCP: `devhub plugin list`로 목록을 봅니다. `devhub plugin update claude --yes`(오래된 것을 모두 업데이트하려면 `--all`, 미리 보기만 하려면 `--dry-run`). MCP에서는 `devhub_plugin`의 `list`와 `update`(`confirm: true` 필요). skill은 소유자가 devhub 업데이트를 요청했을 때만, 어떤 agent를 업데이트할지 먼저 설명한 뒤 사용하도록 agent에게 지시합니다. 결과의 `restartServer`가 `true`이면 `devhub server restart`를 실행할지 묻습니다.

![새 버전 알약에 각 agent의 plugin이 나열됨](../images/en/plugin-update.png)
![업데이트 진행 상황](../images/en/plugin-update-progress.png)

### 관리 UI에서 plugin 설치하기

devhub는 이 컴퓨터에 Claude Code, Codex, Antigravity, Orca가 있는지 감지합니다. agent는 있는데 devhub plugin이 없으면 헤더의 버전 태그 목록에 "설치 안 됨"으로 표시합니다. 없는 agent는 표시하지 않습니다.

1. 해당 행의 "설치"를 누르면 실행할 명령을 먼저 보여 줍니다.
2. 확인한 뒤 각 단계의 결과를 봅니다. plugin은 새 agent 세션부터 로드됩니다.
3. Orca는 권한 승인이 필요합니다. 아래 "Orca 권한 승인"을 참고하세요.

| agent | 대신 실행하는 명령 |
|---|---|
| Claude Code | `claude plugin marketplace add vantist/DevHub`, `claude plugin install devhub@devhub` |
| Codex | `codex plugin marketplace add vantist/DevHub`, `codex plugin add devhub@devhub` |
| Antigravity | `agy plugin install https://github.com/vantist/DevHub` |
| Orca | `orca plugin install vantist/DevHub` |

- "agent가 있다"는 해당 명령을 찾을 수 있다는 뜻입니다. Claude 앱이나 Orca만 있고 명령이 없으면 수동 설치 방법을 보여 주며 버튼은 없습니다.
- CLI와 MCP: `devhub plugin list`로 설치 안 된 항목을 확인하고 `devhub plugin install codex --yes`(또는 `--all`, `--dry-run`은 미리보기). MCP는 `devhub_plugin`의 `install`(`confirm: true` 필요). 감사 기록에 남습니다(`plugin.install`).

![버전 태그에 설치된 plugin과 설치 안 된 plugin이 표시됨](../images/en/plugin-install.png)

### Orca 권한 승인

Orca 플러그인을 설치하거나 업데이트할 때 승인이 필요하면 결과 화면에 Orca가 요청하는 권한, 플러그인이 추가하는 항목, 소스가 표시됩니다(권한 설명은 Orca의 영어 원문입니다). "승인하고 설치" 또는 "승인하고 업데이트"를 눌러야만 devhub가 `--approve <fingerprint>`를 붙인 명령을 실행하고, 결과를 같은 화면에 표시합니다.

![Orca가 요청하는 권한과 승인 버튼](../images/en/plugin-approve.png)

- fingerprint는 devhub 서버가 방금 읽은 Orca 출력에서 가져옵니다. 화면은 어느 결과를 승인할지만 알려 주며, 한 번 사용한 결과는 무효가 됩니다.
- 승인하기 전에 플러그인 내용이 바뀌면 Orca가 새 fingerprint를 돌려주므로 권한을 다시 보여 줍니다. 다시 눌러야 합니다.
- 권한 목록이나 소스가 없거나, 형식을 알 수 없거나(예: 새 Orca에서 형식이 바뀐 경우), 한 항목이 2000자를 넘으면 승인 버튼이 없습니다. 결과 화면에 표시된 명령을 터미널에서 실행해 권한을 확인한 뒤, 출력된 `--approve` 명령을 실행하세요.
- CLI와 MCP에는 승인 기능이 없으며, `POST /api/plugins/approve`는 `X-Devhub-Actor`가 있거나 브라우저의 웹 UI에서 보내지 않은 요청을 거부합니다. 감사 로그에 기록합니다(`plugin.approve`).
- **한계**: 이 검사는 실수를 막을 뿐 의도적인 위조는 막지 못합니다. 내 계정으로 실행되는 로컬 프로세스(임의의 명령을 실행할 수 있는 agent 포함)는 브라우저 헤더를 위조하거나 브라우저를 조작해 버튼을 누를 수 있고, 관리 API는 이를 구분하지 못합니다. 그런 프로세스는 `orca plugin install --approve`를 직접 실행할 수도 있습니다.

### 업데이트 후 재시작이 필요한가요?

대부분의 업데이트는 **devhub 서버 재시작이 필요 없고** 코어가 바뀐 경우에만 필요합니다. 각 버전은 `package.json`에 `devhub.coreVersion`을 선언하며, 업데이트 알림과 `devhub server status`가 이를 이용해 이번 업데이트에 재시작이 필요한지, 설정을 변환하는지 알려 줍니다.

| 부분 | 업데이트 후 적용 방식 | 재시작? |
|---|---|---|
| 관리 UI(`src/ui/`(`index.html`, 프런트엔드 모듈, 로케일 파일)) | 서버는 몇 초마다 설치된 plugin 버전 디렉터리를 다시 확인하고 코어가 같은 새 버전이 나타나면 바로 거기서 제공합니다. 열려 있는 페이지가 이를 감지해 헤더에 "화면 업데이트됨"을 표시하며 새로고침하면 적용됩니다 | 아니요 |
| CLI, MCP 서버, SessionStart hook, skill, 명령 | 호출이나 세션마다 새 프로세스이므로 새 plugin 디렉터리를 그대로 사용합니다 | 아니요 |
| 서버 코어(프로세스 관리, 프록시, TLS, 관리 API, 설정과 상태 형식) | 실행 중인 프로세스에 이미 로드되어 있습니다. 전환하려면 `devhub server restart`가 필요합니다(devhub 서버만 재시작됩니다) | 예 |

![재시작이 필요 없는 새 버전](../images/en/update-pill.png)
실행 중인 버전은 devhub 제목 옆에 항상 표시되며 팝오버에는 설치된 버전, 코어 버전, 해당 버전의 Release 페이지와 변경 기록 링크가 표시됩니다. 설치된 버전이 실행 중인 버전과 다르면 "devhub 서버 지금 재시작"도 표시되고, 다른 에이전트의 플러그인이 오래되었으면 선택한 뒤 "업데이트 후 재시작"을 누를 수 있습니다. ![헤더의 버전 태그](../images/en/version-tag.png)
"서버 재시작 필요" 알약의 팝오버에도 "devhub 서버 지금 재시작" 버튼이 있습니다. 페이지에서 확인하면 `POST /api/server/restart`가 호출되고 서버가 독립 프로세스를 띄워(Windows에서는 WMI 경유) `devhub server restart`와 같은 절차를 실행해 설치된 최신 버전으로 전환합니다. devhub만 재시작하며 관리 중인 서비스는 영향을 받지 않습니다. 새 서버가 준비되면 페이지가 폴링하다가 스스로 새로고침합니다. `devhub server` 명령으로 시작하지 않은 인스턴스는 409를 받습니다.

![devhub 서버 재시작이 필요한 새 버전](../images/en/update-pill-restart.png)
![재시작 전 페이지 안의 확인](../images/en/restart-confirm.png)

- **알림의 세 가지 문구**: 새 버전이 아직 설치되지 않았을 때 알약과 SessionStart 힌트는 "재시작은 필요 없습니다. 페이지를 새로고침하면 됩니다" 또는 "devhub 서버 재시작이 필요합니다(서비스는 영향을 받지 않습니다)"라고 말합니다. 새 버전이 설치되었지만 실행 중인 서버가 아직 이전 버전이면(코어가 다르거나, 코어는 같고 UI만 교체된 경우) 알약에 "서버 재시작 필요"가 표시됩니다. UI가 이미 교체되었을 때는 "화면 업데이트됨"이 표시됩니다. 원격이 `coreVersion`을 선언하지 않았다면(오래된 버전) 재시작이 필요한 것으로 간주합니다. 업데이트에 설정이나 상태 형식의 업그레이드가 포함되면 알림에 "시작할 때 자동으로 변환됩니다(먼저 `.bak-<시각>`으로 백업)"가 덧붙습니다.
- **재시작해도 서비스는 멈추지 않습니다**: 관리 중인 프로세스는 자신의 프로세스 그룹으로 시작하며 출력은 로그 파일에 직접 기록되고 pid는 `state.json`에 기록됩니다. `devhub server stop／restart`가 신호를 보내는 것은 devhub 자신뿐이며 새 서버는 `state.json`에서 이들을 인계받습니다(같은 pid, 같은 로그). 컨테이너는 원래 엔진이 관리합니다. claim, 활동 기록, worktree 선택, 스택 상태는 모두 파일에 있으며 재시작 후에도 이어집니다. 테스트에서 재시작 중에도 서비스 연결은 끊기지 않았고 pid도 바뀌지 않았습니다.
- **재시작이 잠시 영향을 주는 것**: HTTPS 프록시(443／80)와 관리 UI는 이전 서버가 중지된 뒤 새 서버가 준비될 때까지 접근할 수 없습니다(보통 몇 초. port에서 대기할 수 있는 프로세스는 하나뿐이라 이전 것을 닫기 전에 새것을 시작할 수는 없습니다). 진행 중인 스택 시작 요약과 상태 점검 기록은 메모리에 있으므로 재시작 후 다시 계산됩니다. 진행 중인 prestart와 이미지 빌드는 더 이상 추적되지 않으므로 끝날 때까지 기다린 뒤 재시작하세요.
- **Windows**: 서비스는 프로세스 그룹을 쓰지 않으며 devhub를 중지할 때 시작한 서비스를 일부러 함께 종료하지 않습니다(`/T` 없음). 인계도 `state.json`의 pid에 의존합니다. 이 흐름은 아직 실제 Windows에서 검증되지 않았습니다. 인수 항목은 [windows-acceptance.md](windows-acceptance.md)를 참고하세요.
- **이전 버전과의 호환**: 새 서버는 이전 형식의 `services.json`이나 `state.json`을 로드할 때 백업한 뒤 자동으로 변환합니다([설정 레퍼런스](configuration.md#설정-파일-형식-버전) 참고). 자신보다 새로운 형식은 이유를 설명하며 거부합니다. 새 CLI와 이전 서버, 이전 CLI와 새 서버의 조합도 동작이 명확합니다(호환되거나, 업데이트 또는 재시작을 안내하는 명확한 메시지).

## 서버 시작과 자동 시작

plugin 디렉터리에는 서버 프로그램이 통째로 들어 있으므로 설치한 뒤 clone 없이 시작할 수 있습니다.

```sh
devhub server start      # ~/.config/devhub/runtime/으로 복사한 뒤 백그라운드로 시작합니다. node_modules가 없으면 사본 안에서 npm ci --omit=dev를 실행합니다
devhub server status     # pid, sourceRoot, runtimeRoot, 버전, 가동 시간. 이 CLI나 소스가 실행 중인 것보다 새로우면 재시작을 권합니다
devhub server restart    # 코어가 바뀌었을 때 필요(알림이 알려 줍니다): 사본을 다시 만들어 새 버전으로 전환합니다. 관리 중인 서비스는 영향을 받지 않습니다
devhub server stop       # devhub 자체만 중지합니다. 관리하는 서비스는 계속 실행됩니다
```

서버는 **agent 세션에 묶이지 않습니다**. 세션이 끝나거나 닫혀도 계속 실행되며 중지하려면 `devhub server stop`을 씁니다. 또한 plugin 디렉터리에서 직접 실행되지 않고 설정 디렉터리의 `runtime/<버전>-<짧은 해시>/` 사본에서 실행됩니다(macOS／Linux는 `~/.config/devhub/runtime`, Windows는 `%APPDATA%\devhub\runtime`). 그래서 plugin 업데이트나 이전 디렉터리 정리가 실행 중인 서버에 영향을 주지 않습니다. 새 버전으로 전환하기 위해 `devhub server restart`가 필요한 것은 코어가 바뀐 plugin 업데이트뿐입니다([업데이트 후 재시작이 필요한가요?](#업데이트-후-재시작이-필요한가요) 참고). 명령 세부 사항, 단일 인스턴스 규칙, 파일 위치는 [getting-started.md](getting-started.md#server-명령으로-관리하기)를 참고하세요.

**기본적으로는 수동으로만 시작할 수 있습니다.** agent 세션이 시작될 때 자동으로 시작하려면 자동 시작을 켭니다(기본값 `false`).

```sh
devhub server autostart on     # 또는 관리 UI 헤더의 "설정"에서 "agent 세션 시작 시 devhub 자동 시작"을 체크
devhub server autostart off
```

이것은 `~/.config/devhub/services.json`(Windows는 `%APPDATA%\devhub\services.json`)의 최상위 필드 `"server": { "autoStart": true }`이며 UI 스위치와 CLI는 같은 곳에 씁니다.

| autoStart | SessionStart hook(`scripts/session-hint.mjs`)의 동작 |
|---|---|
| `false`(기본) | 힌트만 표시합니다. devhub가 실행 중이 아니면 agent에게 사용자에게 물어보라고 알리고, 사용자가 `/devhub:start` 또는 `devhub server start`를 실행하도록(또는 허락을 받아 agent가 대신 실행하도록) 안내하며 자동 시작을 켜는 방법을 설명합니다 |
| `true` | devhub가 실행 중이 아니면 백그라운드에서 `devhub server start`를 실행하고(detached. 사용 가능해질 때까지 최대 8초 대기. hook의 타임아웃은 12초) 결과를 한 줄 출력합니다. 이미 실행 중이면 힌트만 표시합니다 |

- hook의 실패(로드, 감지, 설정 읽기, 시작)는 힌트만 출력하고 exit 0으로 끝나므로 세션을 망가뜨리지 않습니다.
- Claude Code와 Antigravity에는 SessionStart hook이 있습니다(같은 스크립트. Antigravity는 `--agy`로 JSON을 받음). Codex의 plugin 형식은 hook을 로드하지 않으므로 거기서는 **수동으로만 시작할 수 있습니다**(`devhub server start`). skill은 devhub가 실행 중이 아닐 때 agent가 제멋대로 시작하지 않고 먼저 사용자에게 묻도록 지시합니다(자동 시작이 켜진 Claude Code나 Antigravity 세션은 제외).
- 여러 agent가 동시에 세션을 열어도 서버는 하나만 실행됩니다(단일 인스턴스). plugin 업데이트 뒤에도 실행 중인 것은 여전히 이전 사본입니다. `devhub server status`와 SessionStart 힌트가 소스가 업데이트되었음을 알려 주며 `devhub server restart`로 새것으로 전환됩니다.

### 환경 변수 정리

`devhub server start`, SessionStart hook, 그리고 devhub가 서비스, prestart 단계, 컨테이너, `orca`／`git`／`glab` 같은 외부 명령을 시작할 때마다 agent 세션의 환경 변수는 상속되지 않습니다.

- 제거되는 것: 접두사 `ORCA_`, `CLAUDE_`, `CLAUDECODE`, `CODEX_`, `ANTHROPIC_`, `AGY_`, `ANTIGRAVITY_`와 `*_TOKEN`, `*_SECRET`, `*_API_KEY`.
- 유지되는 것: `PATH`, `HOME`, `USER`, `LANG`, `TMPDIR`, `SHELL`, 프록시(`HTTPS_PROXY`, `NO_PROXY` 등), `NODE_*`, `DEVHUB_*`. 위 규칙에 해당하지 않는 다른 변수는 평소처럼 유지됩니다. 서비스가 `services.json`의 `env`에 설정한 변수는 평소처럼 주입됩니다.
- 이유: 이 값들은 세션이 끝나면 무효가 되므로 상속하면 `orca` 같은 CLI가 실패합니다. 또한 token이 오래 실행되는 데몬과 그것이 시작하는 모든 개발 서버에 남아 있어서는 안 됩니다.
- devhub 서버 자신이 읽어야 하는 `ORCA_CLI_COMMAND`, `CLOUDFLARE_API_TOKEN`, `DUCKDNS_TOKEN`은 서버 프로세스에는 유지되지만 서비스와 외부 명령에는 전달되지 않습니다.
- 특정 변수를 통과시키려면(예: 서비스에 `GITHUB_TOKEN`이 필요하거나 `glab`이 `GITLAB_TOKEN`으로 로그인하는 경우): `services.json`에 `"server": { "envPassthrough": ["GITHUB_TOKEN"] }`를 설정합니다(이름은 대소문자를 구분하지 않음). 이후에 시작한 서버와 자식 프로세스만 가져가며 이미 실행 중인 서버에는 `devhub server restart`가 필요합니다.

### plugin과 npm link 병행

clone에서 `npm link`를 실행했다면 전역 `devhub`가 clone을 가리키며 plugin의 것과는 다른 CLI입니다. 어느 쪽이 기준인지:

- **agent가 plugin(명령, skill)으로 호출할 때**: 항상 plugin의 사본이며 전역 `devhub`의 영향을 받지 않습니다.
- **터미널에서 `devhub`를 직접 입력할 때**: 전역(clone)의 것입니다. plugin과 버전이 같으면 `server status`는 "소스가 다름" 정보만 표시하고 재시작을 권하지 않습니다. JSON의 `relation`은 `same`입니다.
- `relation`이 `newer`(이 CLI가 더 새로움)일 때만 `devhub server restart`를 권합니다. `older`(이 CLI가 더 오래됨)이면 이것으로 재시작하지 말라고 경고하고 `server restart`도 거부합니다. 정말 다운그레이드하려는 경우에만 `--force-older`를 붙입니다.
- 터미널의 `devhub`를 plugin과 맞추려면: `npm unlink -g devhub` 또는 `node <plugin 디렉터리>/bin/devhub.mjs`를 직접 사용합니다.

## CLI와 skill 설치하기(plugin을 쓰지 않을 때)

CLI:

```sh
cd <devhub 디렉터리> && npm link      # 이후 어느 디렉터리에서나 devhub를 실행할 수 있습니다
devhub --help
```

기본적으로 `http://127.0.0.1:4999`에 연결하며 `DEVHUB_URL`로 바꿀 수 있습니다(127.0.0.1／localhost의 http만 허용). devhub가 실행 중이 아니면 exit 4와 시작 명령(`devhub server start`)을 알려 줍니다.

skill은 repo의 `skills/devhub/SKILL.md`에 있습니다. 각 agent가 읽을 수 있도록 symlink를 만드세요(경로를 자신의 devhub 디렉터리로 바꿉니다).

```sh
ln -s <devhub 디렉터리>/skills/devhub ~/.claude/skills/devhub     # Claude Code
ln -s <devhub 디렉터리>/skills/devhub ~/.agents/skills/devhub     # Codex 등
```

## 자주 쓰는 명령

범주별입니다. 모든 명령에 `devhub <명령> --help`가 있습니다. UI 기능과 CLI의 전체 대응(의도적으로 제외한 항목 포함)은 [cli-parity.md](cli-parity.md)를 참고하세요.

**서비스 작업**

```sh
devhub restart --here --reason "PR #60 확인"            # worktree 디렉터리 안에서: 그 repo의 모든 서비스를(백엔드 먼저) 재시작하고 port가 준비될 때까지 기다립니다
devhub restart api --here --reason "PR #60 확인"        # 지정한 서비스만 재시작합니다(--worktree <경로>로 다른 worktree 지정)
devhub restart 5411              # 서비스는 port(5411 또는 :5411), 프록시 경로(/demoapi), 표시 이름("Demo API")으로도 지정할 수 있습니다
devhub start|stop <서비스...>    # --takeover는 외부 프로세스가 점유한 port를 인수합니다
devhub stop <서비스> --force     # "중지 중"인 서비스를 강제로 종료합니다(UI의 강제 중지와 같음)
devhub stop <서비스> --exact-key  # 인자를 정확한 key로 취급(공백 제거·port/경로/이름 조회 없음, key가 없으면 실패). 프로그램용으로, 비슷한 다른 서비스에 적용되지 않음
devhub rebuild api --restart     # prestart를 강제 실행합니다(컨테이너 서비스는 이미지를 다시 빌드). --rebuild는 start／restart에 붙일 수 있습니다
```

**프로젝트와 스택**

```sh
devhub project list                                  # 프로젝트 행(UI의 프로젝트 그룹)
devhub project start|restart|stop <프로젝트|repo>    # 일괄 작업. --worktree <경로> 또는 --here로 worktree 지정
devhub repo list|add|remove                         # repo 목록. add [경로] [--name <이름>]으로 설정의 repos에 저장
devhub stack list|show|start|stop|restart <이름>
devhub stack create <이름> --members a,b,@다른스택    # 또는 --from-running(실행 중인 서비스를 스택으로 저장), --file <경로>
devhub stack update <이름> --members a,b    devhub stack rename <이전 이름> <새 이름>    devhub stack delete <이름> --yes
```

스택이나 프로젝트가 다른 worktree를 원해서 실행 중인 스택과 충돌하면 기본적으로 exit 3입니다. `--switch`는 전환하고 `--keep-existing`은 현재 것을 유지합니다.

**서비스 설정**

```sh
devhub service list|show <서비스> [--reveal]         # show: 상태와 전체 설정. env 값은 기본적으로 ***로 마스킹되며 --reveal은 원래 값을 표시
devhub service add --set key=foo --set path=/foo --set port=3000 --set cwd=. --set cmd="npm run dev"
devhub service update <서비스> --set env.PORT=3000    # --set만: 현재 설정에 병합. --file／표준 입력의 JSON: 설정 전체를 교체
devhub service delete <서비스> --yes
devhub service select <서비스> --worktree <경로>      # 선택만 바꾸며 시작／중지는 하지 않습니다
devhub service suggest [--here] [--json]             # 읽기 전용: 아직 devhub에 없는 프로젝트를 스캔해 서비스를 제안합니다(아래 참고)
devhub service restart-at <서비스> [list|add|remove|set|clear] [HH:MM ...]   # 정시 재시작 시각(다음 절 참고)
devhub service containers                            # 엔진의 모든 컨테이너
devhub service import-container <컨테이너 이름> [--key <key>] [--set key=value ...]
```

`--set`은 반복할 수 있고 필드는 `a.b`로 중첩 안까지 지정할 수 있습니다. 값은 JSON으로 파싱되면 JSON, 아니면 텍스트입니다. `env.*`는 항상 텍스트입니다. 검증은 UI와 같습니다.

`service show`와 `GET /api/state`의 `conf`에서는 `env`, `environment`, `build.args`의 비밀 값이 `***`로 마스킹됩니다(`postgres://u:***@h`). agent가 읽은 내용은 대화 기록에 남기 때문입니다. 원래 값이 필요하면 `--reveal`(API: `?reveal=1`)을 붙입니다. 저장할 때 값이 `***`인 필드는 거부됩니다(마스킹된 값을 다시 써서 실제 비밀을 덮어쓰는 것을 막기 위해). 이유는 메시지로 설명됩니다. `--set`만 쓴 `service update`는 자동으로 원래 값을 기반으로 하므로 영향이 없습니다. `--file`／표준 입력으로 설정 전체를 교체하려면 먼저 `service show <서비스> --reveal --json`에서 `conf`를 가져오세요. MCP의 `devhub_service show`와 `devhub_observe env`는 항상 마스킹하며 `--reveal`이 없습니다.

**worktree 초기화**

```sh
devhub worktree-init suggest --all --json > suggest.json   # 설정된 서비스(cwd／envFile 범위)를 바탕으로 서비스가 있는 모든 프로젝트의 제안을 만듭니다(경로만, 내용은 읽지 않음). 프로젝트 하나만이면 suggest <프로젝트>
devhub worktree-init suggest --service api                 # 서비스 하나. 서비스 단위에 쓰기: devhub service update api --set 'worktreeInit={"copy":[".env"],"deps":"auto"}'
devhub worktree-init set --all --file suggest.json         # 검토하고 필요 없는 것을 뺀 뒤 한꺼번에 기록합니다. 이미 설정이 있는 프로젝트는 --overwrite가 없으면 건너뜁니다
devhub worktree-init set my-app --file my-app.json         # 프로젝트 하나. --set 'copy=[".env*"]'로 필드 하나만 변경, --remove로 제거
devhub worktree-init show [<프로젝트>]                     # 설정, 메인 checkout, 각 worktree의 초기화 여부
devhub worktree-init apply my-app --worktree <경로>        # 기존 worktree에서 수동으로 다시 실행합니다. --force는 기록된 복사, 링크, run 명령도 다시 실행합니다
# 초기화 후 명령 run(worktree마다 한 번. 환경 변수 DEVHUB_MAIN_CHECKOUT, DEVHUB_WORKTREE. 서비스 단위에는 DEVHUB_SERVICE, DEVHUB_SERVICE_CWD가 추가됨).
# 예: next.config.ts가 git에 추적되고 메인 checkout이 skip-worktree로 로컬 변경을 숨기고 있다면 새 worktree에 이것이 필요합니다:
devhub service update web --set 'worktreeInit={"run":["cp \"$DEVHUB_MAIN_CHECKOUT/src/frontend/next.config.ts\" next.config.ts","git update-index --skip-worktree next.config.ts"]}'
```

자동으로 실행되는 것은 새 worktree에서 서비스를 처음 시작할 때뿐입니다([configuration.md](configuration.md#worktree-초기화) 참고). `suggest`를 쓰면 agent가 모든 프로젝트를 한 번에 설정할 수 있습니다. 각 프로젝트의 `suggest.proposal`은 그대로 `set`할 수 있는 프로젝트 단위 설정입니다(여러 서비스가 공유하거나 서비스의 `cwd` 밖에 있는 항목만 있으며 비어 있을 수도 있습니다). 한 서비스에만 속한 제안은 `suggest.serviceProposals`(key → `{ copy, deps }`, `service update`로 기록. `suggest`의 텍스트 출력에 바로 쓸 수 있는 명령이 나열됩니다)에 있으며 `configured: true`는 이미 설정이 있다는 뜻입니다.

**관찰**

```sh
devhub status [서비스|스택]       # 상태, port, worktree, pid, 가동 시간, 외부 점유 여부, worktree 삭제 여부(worktreeMissing)
devhub logs api --tail 100       # 기본은 --tail 50. --since <ISO>, --follow도 있습니다
devhub worktrees [--repo <이름>] [--refresh] [--details]   # --refresh는 캐시를 건너뛰고 즉시 다시 가져옵니다. --details(--repo 필요)는 커밋하지 않은 변경과 마지막 커밋 시각을 더합니다
devhub audit                     # 아래 "감사" 참고
devhub env api [--here|--worktree <경로>]            # 환경 스냅샷: 실제 cwd, 환경 변수(민감한 값은 마스킹), envFile, 도구 버전, 준비 상태 확인. 시작되지 않을 때는 먼저 여기를 보세요
```

CLI에는 로그 "지우기"가 없습니다. UI의 "지우기"는 화면만 비우고 로그 파일은 건드리지 않습니다.

**claim**

```sh
devhub claim --here --reason "PR #60 로그인 흐름 테스트"           # 이유를 적어 claim, 아래 "claim" 참고
devhub release --here / devhub claims
devhub release <서비스> --override --yes             # 다른 사람의 claim을 수동으로 해제합니다(감사 로그에 기록됨)
```

**프록시와 인증서**

```sh
devhub proxy status|rebind|logs [--tail N] [--follow]
devhub proxy renew --yes         # Let's Encrypt에 인증서를 요청합니다. 횟수 제한이 있습니다
devhub tls show                  # 설정과 token이 "설정됨／설정되지 않음"인지(내용은 절대 표시하지 않음. 설정되지 않았을 때는 입력 위치를 덧붙임)
devhub tls test [--set key=value ...] [--set-ip --yes]   # 호스트 이름 해석이 실패할 때 원인을 구분합니다. DuckDNS의 A 레코드는 기본적으로 자동 설정되며 --set-ip는 자동 설정이 꺼져 있을 때의 일회성 설정입니다(공개 DNS를 바꾸므로 동의가 필요)
devhub tls apply --yes [--set host=... --set dnsProvider=...] [--token-stdin | --token-file <경로> | --clear-token] [--reissue]
devhub tls apply --yes --set mode=local-ca --set host=dev.localhost   # 로컬 자체 서명 CA. 도메인도 token도 필요 없음
devhub ca path                   # 루트 CA 인증서 경로
devhub ca trust                  # 각 플랫폼의 신뢰 설치 명령을 출력하기만 하며 권한 상승은 하지 않습니다
```

`--set`으로 쓸 수 있는 필드: `host`, `mode`(`letsencrypt`｜`local-ca`｜`custom`), `certFile`과 `keyFile`(custom용), `dnsProvider`, `cfEnvFile`, `duckdnsEnvFile`, `certDir`, `duckdnsSetIp`, `txtResolvers`(JSON), `domains`(다른 도메인, JSON 배열, [https-proxy.md](https-proxy.md#추가-도메인) 참고). DNS token은 사용자가 관리 UI에서 입력합니다. [DNS 공급자 token(agent용)](#dns-공급자-tokenagent용)을 참고하세요. `--token-stdin`(표준 입력)과 `--token-file`(파일)은 사용자가 자기 터미널에서 실행하기 위한 대안이며 agent가 사용자를 대신해 실행해서는 안 되고, 둘 다 **명령줄 인자를 받지 않으며**(셸 기록과 프로세스 목록에 남기 때문) 출력하지도 않습니다. `--clear-token`은 현재 공급자의 token을 지웁니다. Let's Encrypt 모드에서는 호스트 이름이나 공급자를 바꾸면 인증서를 다시 요청하므로 `--reissue`도 필요하며 없으면 exit 8입니다. `local-ca`와 `custom`은 외부에 요청하지 않으므로 필요 없습니다. `devhub ca trust`의 명령은 사용자가 직접 실행해야 하며(일부는 sudo 필요) agent가 사용자를 대신해 시스템 신뢰를 설치해서는 안 됩니다.

**컨테이너 엔진**

```sh
devhub machine status            # Podman machine과 실행 중인 컨테이너
devhub machine start
devhub machine stop --yes        # machine 안의 모든 컨테이너를 중지합니다. 영향을 받는 컨테이너를 먼저 나열합니다
```

**devhub 자체**

```sh
devhub server start|stop|restart|status|autostart [on|off]|restore [on|off]   # 이전 절 참고
devhub server token [on|off|regenerate|url]     # 관리 API의 선택적 token. 아래 "관리 API token" 참고
devhub server proxy-admin [on|off]              # 프록시 도메인의 /devhub/ 진입점(기본은 on)
devhub config path               # 설정 파일 위치
devhub config export             # 현재 설정. 이름에 token／secret／password／key／credential／auth가 들어 있는 값은 ***로 마스킹됩니다
devhub ai status|enable|disable|revoke|ask   # AI 제안(기본값 꺼짐). 아래 "AI 제안" 참고
devhub mcp                      # stdio MCP 서버(아래 "MCP 서버" 참고. 보통 클라이언트가 시작하며 직접 실행하지 않습니다)
```

`config export`는 `cmd` 문자열 안에 직접 쓴 비밀은 감지하지 못하므로 어딘가에 붙여 넣기 전에 직접 확인하세요.

### 사용자의 동의가 필요한 작업

사용자의 명시적인 동의 없이는 다음 작업을 실행하지 마세요. CLI는 `--yes`가 없으면 항상 거부하고 이유를 설명합니다(exit 8. 대화형 터미널에서는 확인을 요청): `proxy renew`, `service delete`, `stack delete`, `machine stop`, `tls apply`(인증서 재요청), `release --override`.

`--here`는 현재 디렉터리(하위 디렉터리 포함)를 repo와 worktree에 대응시킵니다(git으로 가져옴. 목록에 아직 없는 repo는 첫 호출 때 자동 발견). `--wait`(기본 켜짐)는 port가 대기를 시작하거나 실패할 때까지 기다리고 `--no-wait`는 기다리지 않으며 `--timeout <초>`로 타임아웃을 설정합니다(기본 120). 외부 프로세스가 점유한 port를 건드리는 것은 `--takeover`뿐입니다. 실패하면 그 서비스 로그의 마지막 50줄이 출력됩니다.

모든 명령이 `--json`을 지원합니다(성공이든 실패든 JSON 객체 하나).

```sh
$ devhub restart --here --reason "PR #60 확인" --json
{"project":"acme-shop","ok":true,"state":"done","steps":[{"service":"shopApi","action":"restart","status":"up"},{"service":"shopWeb","action":"restart","status":"up"}],"claim":{"session":"s-5ec06e534b","expiresAt":1795679055152,"services":["shopApi","shopWeb"],"reason":"PR #60 확인"}}
$ devhub status shopApi --json
{"ok":true,"services":[{"key":"shopApi","status":"running","port":5601,"external":false,"pid":75466,"uptimeSec":42,"worktreeBranch":"main","lastOp":{"actor":"agent:claude","op":"restart","at":1795677255152}, ...}]}
```

## 서비스 지정

서비스를 받는 모든 명령(status, start, stop, restart, logs, rebuild, claim, release)은 key(`demoapi`), port(`5411` 또는 `:5411`. 숫자만 있는 값은 항상 port로 취급), 프록시 경로(`/demoapi`. 대소문자 구분 없음, 프록시와 같은 규칙으로 대조), 표시 이름(`"Demo API"`. 대소문자 구분 없음)을 받습니다. 찾지 못하거나 여러 서비스에 일치하면 exit 1을 반환하며 후보를 나열합니다. `--here`와 함께 쓸 수 있습니다(`devhub restart 3000 --here`). 컨테이너 서비스도 port로 지정할 수 있습니다. port가 설정된 어떤 서비스에도 속하지 않으면 그것을 점유한 프로세스는 건드리지 않습니다.

## 종료 코드

| 종료 코드 | 의미 |
|---|---|
| 0 | 성공 |
| 1 | 실패(시작 후 종료, 타임아웃, 검증 오류, 찾지 못함 또는 여러 서비스에 일치 등). 오류 메시지를 읽을 수 있습니다 |
| 2 | 사용법 오류 |
| 3 | 충돌: 서비스가 다른 worktree에서 실행 중인 스택에 쓰이고 있습니다. 조용히 전환하지 않고 충돌 내용을 반환하며, 확인한 뒤 `--switch`(예전 이름 `--force-switch`) 또는 `--keep-existing`을 붙입니다 |
| 4 | devhub에 연결할 수 없음 |
| 5 | 서비스를 다른 세션이 claim함. `--force-switch`로는 덮어쓸 수 없습니다. `--wait-claim`이 시간 초과될 때도 반환됩니다 |
| 6 | `devhub server`: 관리 API의 port를 devhub가 아닌 프로세스가 점유합니다(그 프로세스는 절대 중지하지 않음). 6을 반환하는 것은 `/api/server`가 명시적으로 응답하고 devhub가 아닐 때뿐입니다 |
| 7 | `devhub server`: port에 있는 것이 devhub인지 확인할 수 없음(요청이 약 3초 동안 계속 타임아웃되거나 실패. 막 시작했거나 바쁜 상태일 수 있음). "점유됨"이 아니므로 나중에 다시 시도하세요. `start`／`stop`은 어떤 프로세스도 건드리지 않습니다 |
| 8 | 확인 필요: 파괴적이거나 외부에 영향을 주는 작업에 `--yes`가 없거나, 인증서를 다시 요청하는 작업에 `--reissue`가 없음 |

`devhub server status`는 devhub가 실행 중이 아니면 exit 4를 반환합니다(JSON의 `running`은 `false`).

같은 worktree에서의 재시작은 서비스가 실행 중인 스택에 속해 있어도 그대로 진행됩니다. 다른 worktree로 전환할 때만 충돌로 칩니다.

## 내 worktree에서 검증하기(agent용)

devhub는 소유자의 로컬 서버를 관리하며 서비스마다 인스턴스가 하나뿐입니다. 변경을 검증할 때 agent는 **서비스를 자기 worktree로 전환**합니다. 다른 port를 열거나 두 번째 서버를 직접 시작하지 않습니다.

```sh
devhub status                  # worktree 열: 지금 어느 worktree(또는 메인 checkout)에서 실행 중인지
devhub restart --here --reason "PR #60 확인"          # 서비스를 이 worktree로 전환해 재시작하고 claim합니다. 끝나면:
devhub release --here          # 다른 사람이 되돌릴 수 있게 합니다
```

- 경계: 서비스를 다른 세션이 claim했거나(exit 5) 다른 worktree의 스택이 쓰고 있다면(exit 3) agent는 멈추고 보고합니다. 빼앗지 않고 스스로 `--force-switch`를 붙이지도 않습니다. exit 5는 `--wait-claim`으로 기다릴 수 있습니다.
- 세션이 시작될 때 devhub가 실행 중이고 현재 프로젝트에 서비스가 있으면 SessionStart 힌트가 각 서비스의 key, port, 실행 중인 worktree를 나열하고 테스트 전에 `devhub restart --here`를 실행하라고 알려 줍니다. devhub가 실행 중이 아니거나 조회할 수 없으면 아무것도 추가하지 않습니다. 확인에는 `/api/state` 호출 한 번이 들 뿐입니다(hook이 이미 하던 것).

## devhub에 아직 없는 프로젝트 추가하기(agent용)

프로젝트에 아직 서비스가 없을 때 agent는 설정을 스스로 결정하지 않습니다. 감지 → 미리 채운 제안 → 사용자에게 질문 → 확인 후 추가 → 검증 순서입니다.

```sh
devhub service suggest --here [--json]    # 읽기 전용. devhub가 실행 중이 아니어도 동작합니다(그 경우 repo와 충돌 표시는 없음)
# 사용자가 확인하고 변경 사항을 정한 뒤:
echo '<후보의 config JSON>' | devhub service add
devhub restart --here --reason "PR #60 확인"                      # 검증
```

- 각 후보에는 `config`(그대로 `service add`에 넣을 수 있는 JSON: key, label, repo, cwd, cmd, port, path, healthcheck, envFile, prestart…), `evidence`, `confidence`(`high`／`medium`／`low`), `notes`(이름을 바꾼 key나 port 충돌, 다시 확인할 사항)가 있습니다. agent는 각 필드 값을 근거와 함께 사용자에게 보여 줍니다. **사용자의 확인 없이 서비스를 추가해서는 안 됩니다**.
- 대상: Node(`package.json`의 `dev`／`start`／`serve` 스크립트. Vite, Next, Nuxt, Astro, SvelteKit, Angular, Remix, CRA, Express, Fastify, NestJS의 기본 port와 port 플래그. lockfile에서 `prestart` 설치 단계), .NET(`Properties/launchSettings.json`의 `applicationUrl`), Python(Django `manage.py`, FastAPI／uvicorn, Flask), compose 파일(공개된 port), Procfile의 `web:` 프로세스, `.env`의 `PORT`. 루트, 첫 번째 단계 하위 디렉터리, `src`, `apps`, `packages`, `services` 등의 한 단계 아래를 스캔하며 모노레포에서는 앱마다 후보 하나입니다. 작은 설정 파일만 읽고(`.env`에서는 `PORT`만) 아무것도 쓰지 않습니다.
- SessionStart: devhub가 실행 중이고 현재 디렉터리가 알려진 repo에 속하며 그 repo에 서비스가 없고 후보가 발견되면, 힌트는 검증용 서버가 필요하거나 초기화할 때 `service suggest`를 실행하고 결과를 사용자에게 보여 주며 추가할지 묻도록 agent에게 알립니다. 웹 프로젝트가 아니면 힌트가 나오지 않습니다.
- MCP: `devhub_service`의 `suggest`(`here`/`worktree`). 관리 UI의 서비스 추가 폼을 같은 감지 결과로 미리 채우는 것은 아직 하지 않았으며 이후 과제로 남겨 두었습니다.

## 정시 재시작(agent용)

서비스에는 매일 자동으로 재시작할 시각을 설정할 수 있습니다(예: 라이선스가 매일 만료되는 개발 서버). agent는 CLI나 MCP로 추가, 삭제, 조회, 교체, 비우기를 할 수 있고 한 번에 여러 시각을 줄 수 있습니다. 시각은 `HH:MM`(24시간제, **devhub 서버의 로컬 시간**)입니다. 즉시 적용되며 서비스나 devhub를 재시작할 필요가 없습니다.

```sh
devhub service restart-at api                   # list(작업 생략): 시각 목록과 다음 재시작
devhub service restart-at api add 04:00 13:30   # 여러 개 추가. 이미 있는 것은 무시됩니다(멱등). 결과에 added／ignored가 나열됩니다
devhub service restart-at api remove 13:30      # 삭제. 없던 것은 무시됩니다
devhub service restart-at api set 04:00 16:00   # 목록 전체를 교체
devhub service restart-at api clear             # 모두 비웁니다(정시 재시작을 끕니다)
```

MCP(`devhub_service`. `op`와 `times`는 `restart-at`에만 적용됩니다):

```json
{"action": "restart-at", "service": "api", "op": "add", "times": ["04:00", "13:30"]}
{"action": "restart-at", "service": "api", "op": "list"}
```

- `--json`／MCP 결과: `restartAt`(현재 목록), `added`, `removed`, `ignored`, `nextRestartAt`(밀리초 타임스탬프. 서비스가 실행 중이 아니면 `null`). 형식이 잘못되면(`25:00`, `7pm`) 설명과 함께 exit 1을 반환하고 아무것도 바꾸지 않습니다.
- 규칙: **실행 중인 서비스만 재시작됩니다**(중지된 것은 시작되지 않음). **claim된 서비스는 건너뛰고** 기록하며 나중에 보충하지 않습니다. **놓친 시각(devhub가 실행 중이 아니거나 컴퓨터가 절전)은 보충하지 않습니다**. 모든 자동 재시작과 건너뜀은 감사 로그(실행 주체 `system`, 동작 `schedule.restart`／`schedule.skip`)와 프로세스 서비스의 로그에 남습니다. 설정 변경 자체도 감사됩니다(`service.restart-at`). 전체 규칙은 [configuration.md](configuration.md#정시-재시작)에 있습니다.
- `service update`를 거칠 필요가 없습니다. `restart-at`은 이 필드만 바꾸며 `--reveal`이 필요 없고 env 비밀을 건드리지도 않습니다.

## claim

여러 agent가 각자 자기 worktree에서 작업할 때 claim은 서로 같은 서비스를 다른 곳으로 전환해 버리는 것을 막습니다. `devhub restart --here`는 기본적으로 먼저 그 repo의 서비스를 claim하며(`--no-claim`으로 끔) TTL(기본 30분. `--ttl`로 지정, 상한 4시간) 또는 `devhub release`까지 유지합니다. 보유자는 `devhub claim renew`로 연장할 수 있습니다. claim된 서비스는 다른 세션이 중지, 재시작, worktree 전환을 할 수 없습니다(409가 반환되고 CLI는 exit 5이며 보유자와 만료 시각이 표시됩니다). 같은 worktree의 start는 영향을 받지 않습니다. 세션은 기본적으로 실행 주체와 worktree에서 도출되며 `--session`이나 `DEVHUB_SESSION`으로 지정할 수 있습니다. 데이터는 설정 파일 옆의 `claims.json`에 저장되며 자동으로 만료됩니다.

**claim 이유(필수)**: `--reason "<한 문장>"`(MCP와 API는 `reason`)에 무엇을 하는지, 어느 PR／브랜치인지 적습니다. 예: `--reason "PR #60 로그인 확인"`. `claim`과 `start`／`restart --here`의 자동 claim은 이유가 없거나 공백뿐이면 거부됩니다(CLI exit 2, API 400. `--no-claim`이면 claim하지 않으므로 필요 없음). `claim renew`는 생략할 수 있고(기존 이유 유지) 지정하면 바꿉니다. 막힌 다른 세션이 받는 메시지, `claims`, `status`(JSON의 `claim.reason`), 읽기 전용 MCP, 관리 화면에 표시됩니다. 최대 200자이며 서버가 제어 문자를 없애고 공백을 합치고 초과분을 자릅니다. 업그레이드 전부터 있던 이유 없는 claim은 그대로 불러오며 "이유 없음"으로 표시됩니다.

**claim 기다리기**: `--wait-claim <시간>`(`--ttl`과 같은 형식: `90`, `30m`, `2h`. 상한 30분)을 붙이면 다른 사람의 claim에 막혀도 곧바로 exit 5가 되지 않습니다. CLI는 보유자가 해제하거나 claim이 만료될 때까지 기다린 뒤 이를 얻어 원래 작업을 이어 갑니다. 시간 초과 시에는 얼마나 기다렸는지와 현재 보유자를 알리며 여전히 exit 5입니다. `claim`, `start`／`stop`／`restart`(`--here`의 자동 claim 포함), `project`, `stack`에서 쓸 수 있습니다. 붙이지 않으면 아무것도 달라지지 않습니다. 예: `devhub restart api --here --wait-claim 5m`.
- 대기열이 아닙니다. CLI는 몇 초마다(지터를 더하고 보유자의 claim이 만료되는 순간에도) 요청을 다시 보내며 누가 얻을지는 서버가 원자적으로 결정합니다. 기다리는 사람이 여러 명일 때 누가 이길지는 보장되지 않습니다(선착순으로 하려면 FIFO 대기열이 필요합니다). devhub 서버 재시작은 필요 없습니다.
- 기다리는 동안에는 아무것도 보유하지 않으므로 Ctrl+C로 그냥 끝내면 됩니다. 직접 재시도 루프를 만들지 마세요. claim을 빼앗지도 마세요. JSON이 아닌 모드에서는 stderr에 보유자와 만료 시각이 표시됩니다. `--json`은 마지막에 JSON 하나를 출력하며 `waitedMs`가 추가됩니다(실패 시에도).
- 이 옵션이 `--wait-claim`인 것은 `--wait`／`--no-wait`가 이미 "서비스가 준비될 때까지 기다림"을 뜻하기 때문입니다. MCP 매개변수는 `waitClaim`이며 상한은 5분입니다(MCP 클라이언트에는 호출 타임아웃이 있는 경우가 많으므로 120초 이하이면서 클라이언트의 타임아웃보다 작게 하세요. 클라이언트가 호출을 취소(`notifications/cancelled`)하거나 연결이 끊기면 대기가 즉시 중단되며 원래 작업은 실행되지 않고 claim도 남지 않습니다).

다른 사람의 claim을 수동으로 해제하려면 UI에서 서비스 행 또는 스택 카드 서비스 칩의 🔖를 두 번 클릭하고, CLI에서는 `devhub release <서비스> --override --yes`를 씁니다(감사 로그에 기록되며 해제된 보유자가 표시됩니다). UI에서의 사람의 조작은 제한되지 않지만 먼저 페이지 안에서 "이 서비스는 agent: X가 hh:mm까지 claim했습니다. 그래도 조작하시겠습니까?"라고 확인하며, 확인하면 그 claim이 무효가 되고 감사 로그에 기록됩니다. 서비스 행과 스택 카드의 서비스 칩에는 책갈피 아이콘 아이콘과 만료까지의 카운트다운이 표시되며 두 번 클릭하면 수동으로 해제할 수 있습니다(둘 다 같은 해제 API와 2단계 확인을 사용합니다). claim은 만료되거나 해제될 때만 끝나며 agent 세션이 살아 있는지와 무관합니다. 서비스 행, 스택 카드의 서비스 칩, worktree 전환 메뉴에는 남은 시간이 표시됩니다. 책갈피 아이콘, 스택 카드의 서비스 칩, worktree 전환 메뉴의 claim에 마우스를 올리면 같은 상세 정보(보유자, 세션, 브랜치, 이유, 예약·만료 시각, 해제 방법)가 보입니다.

## 워크스페이스 잠금

서비스나 스크립트가 의존하는 worktree는 잠가서 정리할 때 삭제되지 않게 합니다. `git worktree lock`으로 저장하며 claim과 별개이고 만료되지 않습니다.

```bash
devhub lock <path> --reason "prestart가 이 kit를 사용"   # --here, --worktree <path>
devhub locks
devhub unlock <path> [--override]
```

MCP는 `devhub_lock`(`lock`/`unlock`/`list`)입니다.

**해제 규칙**: 같은 session의 잠금은 바로 해제합니다. 다른 주체의 잠금(UI나 다른 도구의 잠금 포함)은 먼저 exit 5가 되고 이유, 만든 주체, 시각이 반환됩니다(JSON의 `lock`). agent는 그 내용을 보고 해제해도 되는지 판단하며, **판단할 수 없으면 사용자에게 묻습니다**. 해제하기로 한 경우에만 `--override`(MCP `override: true`)를 붙입니다. 덮어쓰기는 감사 로그에 남습니다.

접근 제어가 아닙니다. `rm -rf`와 `git worktree remove -f -f`는 막지 못하므로 잠긴 worktree에 사용하지 마세요.

## DNS 공급자 token(agent용)

Cloudflare와 DuckDNS의 token, 그리고 사용자의 비밀이 필요한 모든 설정은 **사용자 본인이 관리 UI에서만 입력합니다**. agent는 요구하지도, 다루지도, 읽지도 않으며 사용자에게 token을 대화에 붙여 넣으라고 요청하지도 않습니다(대화 기록과 agent의 환경에 남기 때문).

- **위치**: `https://<프록시 호스트>/devhub/`(프록시가 없거나 `proxy-admin`이 꺼져 있으면 `http://127.0.0.1:4999`)를 열고 오른쪽 위의 "설정" 버튼 → 인증서에서 "Let's Encrypt" → DNS 공급자 → 그 공급자의 token 필드 → "적용". 필드에는 "여기에서만 입력하세요. agent는 다루지 않으며 다뤄서도 안 됩니다"라는 레이블이 있고 쓰기 전용이며 화면에는 "설정됨／설정되지 않음"만 표시됩니다.
- **없거나 잘못되었을 때**: `devhub tls show`(MCP의 `devhub_tls show`)는 token이 설정되지 않은 동안 이 위치 안내를 덧붙입니다. `tls test`, `proxy status`／`proxy logs`, 인증서 발급 실패 메시지(token을 찾을 수 없음, Cloudflare 401／403, DuckDNS 거부)에도 같은 안내가 붙습니다. 그대로 사용자에게 전하고 입력했다고 할 때까지 기다린 뒤 `tls test`로 확인하세요.
- **`--token-stdin`／`--token-file`／`--clear-token`**: 사용자가 자기 터미널에서 실행하는 대안으로 남겨 둔 것입니다(예: 브라우저가 없는 환경). agent는 **사용자를 대신해 실행해서는 안 되며 사용자에게 token을 요구해서도 안 됩니다**. MCP는 의도적으로 제공하지 않습니다.
- **관리 API token(`devhub server token`)은 별개입니다**: devhub 자체의 관리 API를 보호하는 것이며 CLI 전용입니다. CLI와 MCP는 `admin.token`을 자동으로 읽으며 agent도 마찬가지로 그 내용을 표시하거나 옮겨 적지 않습니다. 다음 절을 참고하세요.

## 관리 API token과 프록시 진입점

이 절의 token은 devhub **관리 API**의 접근 token이며 DNS 공급자 token과는 관계가 없습니다(이전 절 참고). 둘 다 기본적으로 꺼져 있습니다(이전과 같은 동작). 여러 사람이 공유하는 호스트이거나 같은 컴퓨터의 다른 프로세스가 관리 API를 직접 호출하지 못하게 하려면:

```sh
devhub server token on           # 0600 admin.token을 만들고 server.requireToken을 켭니다
devhub server token url          # 웹 로그인 URL(한 번 열면 HttpOnly／SameSite=Strict 쿠키가 됩니다)
devhub server token regenerate   # 새 token으로 바꿉니다. 이전 것과 쿠키는 즉시 무효가 됩니다
devhub server token off
devhub server proxy-admin off    # 프록시 도메인의 /devhub/는 404를 반환합니다. 관리 UI는 http://127.0.0.1:4999에서만 사용합니다
```

- **agent는 설정할 필요가 없습니다**: CLI, MCP(같은 CLI), SessionStart hook이 자동으로 `admin.token`을 읽고(`DEVHUB_TOKEN_FILE`로 경로 지정 가능) `X-Devhub-Token`을 보냅니다. token이 없으면 오류 메시지가 얻는 방법을 설명합니다. 직접 curl로 호출할 때는 `X-Devhub: 1`과 `X-Devhub-Token`을 보내세요.
- `server token on／off／regenerate`와 `proxy-admin`은 설정 파일을 직접 편집하며 서버가 요청마다 다시 읽으므로 즉시 적용됩니다. UI에서는 token을 켤 수 없지만(스스로 자신을 가두게 되므로) 설정 패널에서 `proxy-admin`은 전환할 수 있습니다.
- 세부 사항과 트레이드오프는 [development.md](development.md#관리-api-token선택)를 참고하세요.

## AI 제안

기본값은 꺼져 있습니다. 소유자가 켜면 devhub는 로컬 agent CLI(Claude Code, Codex, Antigravity)에 설정 질문을 보내 설명과 서비스/스택 변경 제안을 돌려받습니다. **제안일 뿐 아무것도 쓰지 않습니다.**

```sh
devhub ai status                                  # 켜짐 여부, 사용하는 agent, devhub를 시작한 agent, 감지된 CLI와 버전, 동의 상태
devhub ai enable [--agent claude|codex|antigravity] --yes   # 동의 안내를 보여 주고 동의한 뒤에만 켬. 동의하지 않은 agent로 전환할 때도 다시 동의
devhub ai disable                                 # 끄기(동의는 유지)
devhub ai revoke [--agent …]                      # 동의 철회. 사용 중인 agent를 철회하면 기능도 꺼짐
devhub ai ask "이 프로젝트를 devhub에 어떻게 추가하나요?" --here --yes   # --service / --stack / --proxy로 범위 지정 가능
devhub ai ask "그럼 포트는 몇 번으로?" --history turns.json --yes   # 이어서 질문: 앞선 대화 [{"question","answer"}] (- 는 stdin)
```

- **동의**: 동의 안내에는 이 컴퓨터에서 agent CLI를 실행한다는 것, 프로젝트 디렉터리와 시스템 정보를 읽을 수 있다는 것, 그 agent의 사용량을 소모한다는 것, 어떤 데이터를 보내는지가 적혀 있습니다. 동의는 설정 파일의 `server.ai`에 저장되며 철회할 수 있고, 내용이 실질적으로 바뀌면 다시 동의해야 합니다.
- **API에서도 거부**: 꺼져 있거나 그 agent에 동의하지 않았으면 `POST /api/ai/ask`는 항상 403(`aiDisabled` / `aiNotConsented`)을 돌려줍니다. UI를 숨기는 것만이 아닙니다. 질문을 보내려면 `confirm: true`도 필요합니다.
- **보내는 내용**: 질문, 마스킹한 서비스와 스택 설정(**env 값은 절대 보내지 않음**. 비밀처럼 보이는 필드와 URL 안의 인증 정보는 마스킹), 관련 프로젝트 경로와 `service suggest`의 후보, agent가 읽기 전용 MCP로 조회한 서비스 상태와 로그 끝부분(로그 속 흔한 형식의 비밀은 마스킹).
- **agent 제한**: Claude Code는 `--print --permission-mode dontAsk`로 Read/Grep/Glob만 허용하고 Bash와 쓰기 도구는 금지합니다. Codex는 `exec --sandbox read-only`. 작업 디렉터리는 관련 프로젝트뿐이며(`--here` / `--worktree`는 알려진 worktree여야 함) 없으면 빈 임시 디렉터리입니다. CLI가 오래되어 필요한 옵션이 없으면 빠진 옵션을 알려 주고 업데이트를 요청하며, 설치되지 않았거나 로그인하지 않은 경우도 그대로 알려 줍니다.
- **MCP는 devhub 읽기 전용 도구만**: agent에는 `devhub mcp --read-only`(같은 devhub에 연결)만 주고 다른 MCP는 모두 끕니다. 서비스 상태, port 점유, 로그 끝부분, 마스킹한 설정, worktree와 repo 목록은 확인할 수 있지만 시작·중지나 설정 변경은 할 수 없습니다. Claude Code는 `--strict-mcp-config --mcp-config`, Codex는 `--ignore-user-config`(`config.toml`을 읽지 않으므로 모델과 provider는 Codex 기본값)와 함께 plugins와 apps를 끕니다. Antigravity는 `--gemini_dir`로 임시 디렉터리를 지정하고 그 안의 `mcp_config.json`에는 읽기 전용 devhub만 두므로 사용자의 MCP, plugin(완전판 devhub 포함), hook은 불러오지 않습니다. 로그인 상태는 시스템 키체인을 그대로 쓰며 인증 정보는 복사하지 않습니다. `--mode plan --sandbox`로 실행하고 `--settings`로 읽기 전용 devhub의 tool만 허용하므로 파일 쓰기와 명령 실행은 거부됩니다. `--gemini_dir`는 `agy --help`에 없어서 감지할 때 임시 설정으로 `agy mcp list`를 실제로 실행하고, 임시 설정의 MCP만 나올 때 사용 가능으로 보며, 그렇지 않으면 "MCP를 격리할 수 없음"으로 표시하고 사용을 거부합니다(`aiNoMcpIsolation`).
- **제한**: 한 번에 하나, 10분에 최대 10회, 한 번의 타임아웃은 5분이며 취소할 수 있습니다(CLI는 Ctrl-C). 관리 API는 기본적으로 token이 필요 없으므로 AI 제안을 켤 때 `devhub server token on`을 권장합니다.
- **대화 모드**: UI의 대화 패널과 `ask --history`(MCP의 `history` 매개변수)는 앞선 대화도 함께 보냅니다. 서버는 마지막 6턴, 답변당 2000자, 합계 약 8000자까지만 오래된 것부터 버리며 남기고, URL 안의 인증 정보와 비밀처럼 보이는 `NAME=값`을 마스킹합니다. 대화 자체는 브라우저의 localStorage에 저장되며(서버에는 두지 않음), CLI/MCP는 호출하는 쪽이 보관합니다. 서비스에 대한 질문에는 현재 상태(상태, 헬스 체크 오류, 점유 프로세스의 pid와 이름. 로그는 붙이지 않으며 필요하면 agent가 읽기 전용 MCP로 확인)도 함께 붙습니다.
- **적용**: UI는 각 제안을 diff로 보여 주며, 체크하고 "적용"을 누른 뒤 한 번 더 확인해야 기존 API(`POST` / `PUT /api/services`, `/api/stacks`)로 쓰고 전체 검증을 거칩니다. CLI와 MCP는 제안만 돌려주며, agent가 사용자 동의를 받은 뒤 `service add/update`, `stack create/update`로 적용합니다.
- 감사 로그에는 `ai.settings`, `ai.ask`(agent, 범위, 결과. 질문 내용은 기록하지 않음)가 남습니다.


## 감사

상태를 바꾸는 모든 작업(시작, 중지, 재시작, 인수, 다시 빌드, 스택과 서비스 생성／편집／삭제, 프록시 설정, 갱신, claim 생성／연장／해제／만료／덮어쓰기)은 설정 파일 옆의 `audit.jsonl`(JSON Lines, 600)에 추가됩니다: 시각, 실행 주체(`ui`／`agent:<이름>`／`mcp:<클라이언트 이름>`), 출처, 동작, 대상, worktree, 매개변수 요약, 결과와 이유, 소요 시간. token은 기록되지 않으며 env 값도 기록되지 않습니다(서비스 설정은 어떤 필드가 바뀌었는지만 기록). 읽기 전용 조회는 기록되지 않습니다. 파일은 5000건 또는 30일이 지나면 로테이션되며 `audit.1.jsonl` 하나를 남깁니다.

CLI: `devhub audit [--actor ui|agent|mcp|agent:이름] [--service <key>] [--since <ISO>] [--limit N]`. API: `GET /api/audit?limit&actor&target&since`. UI의 활동 기록 패널은 [usage.md](usage.md#활동-기록)를 참고하세요.

## MCP 서버

`devhub mcp`는 stdio MCP 서버입니다. CLI의 작업을 범주별로 17개의 도구로 묶으며 각 도구는 `action` 매개변수로 하위 작업을 구분합니다. MCP를 지원하는 클라이언트가 직접 호출할 수 있습니다. 각 action은 CLI 인자를 만들어 같은 `src/cli/cli.mjs`의 `main`을 호출할 뿐(`--json`)이므로 동작, 종료 코드, claim 규칙이 CLI와 완전히 같으며 별도의 로직은 없습니다. CLI와 MCP의 항목별 대응은 [cli-parity.md](cli-parity.md)를 참고하세요(테스트로 강제됩니다).

| 도구 | 액션 | 대응하는 CLI | 비고 |
|---|---|---|---|
| `devhub_ops` | `start`, `restart`, `stop`, `rebuild` | `start`, `restart`, `stop`, `rebuild` | `services`, `here`, `worktree`, `wait`, `timeout`, `switch`, `keepExisting`, `takeover`, `rebuild`, `force` |
| `devhub_observe` | `status`, `logs`, `env`, `worktrees`, `audit` | 같은 이름 | 읽기 전용. `logs`는 `since`로 폴링(`--follow` 없음) |
| `devhub_claim` | `claim`, `renew`, `release`, `list` | `claim`, `claim renew`, `release`, `claims` | `action`을 생략하면 `claim`. `claim`에는 `reason`(claim 이유) 필수. `release`의 `override`에는 `confirm` 필요. `claim`의 `waitClaim`은 다른 사람의 claim을 기다림(상한 5분) |
| `devhub_worktree_init` | `show`, `suggest`, `set`, `apply` | `worktree-init …` | `repo`, `service`, `all`, `here`/`worktree`, `set`, `json`, `remove`, `overwrite`, `initForce`. `suggest`에 `all`을 붙이면 모든 프로젝트를 한꺼번에 보고 `service`를 붙이면 서비스 하나만 제안합니다. `set`에 `all`을 붙이면 여러 프로젝트를 한꺼번에 기록합니다(프로젝트 단위. 서비스 단위는 `devhub_service update` 사용) |
| `devhub_project` | `list`, `start`, `restart`, `stop` | `project …` | `name`은 프로젝트 또는 repo |
| `devhub_repo` | `list`, `add`, `remove` | `repo …` | `add`는 `path`(기본 cwd)와 `name`. `list`의 `current`가 null이거나 `saved: false`면 추가할지 먼저 사용자에게 확인 |
| `devhub_stack` | `list`, `show`, `create`, `update`, `rename`, `delete`, `start`, `restart`, `stop` | `stack …` | `members`, `fromRunning`, `json`. `delete`에는 `confirm` 필요 |
| `devhub_service` | `list`, `show`, `add`, `update`, `delete`, `select`, `suggest`, `restart-at`, `containers`, `import-container` | `service …` | `set`, `json`. `restart-at`은 `service`, `op`(`list`／`add`／`remove`／`set`／`clear`), `times`(하나 이상의 HH:MM)를 받음. `show`는 항상 마스킹. `delete`에는 `confirm` 필요 |
| `devhub_proxy` | `status`, `rebind`, `renew`, `logs` | `proxy …` | `renew`에는 `confirm` 필요 |
| `devhub_tls` | `show`, `test`, `apply` | `tls …` | DNS token은 다루지 않음(사용자가 UI에서 입력. `show`와 오류 메시지가 위치를 안내). `apply`에는 `confirm` 필요 |
| `devhub_ca` | `path`, `trust` | `ca …` | 읽기 전용이며 명령을 출력하기만 함 |
| `devhub_machine` | `status`, `start`, `stop` | `machine …` | `stop`에는 `confirm` 필요 |
| `devhub_server` | `status`, `start`, `stop`, `restart`, `autostart`, `proxy-admin` | `server …` | `restart`에는 `confirm` 필요. 관리 API의 `token`은 없음(CLI 전용이며 DNS token과 무관) |
| `devhub_config` | `path`, `export` | `config …` | 읽기 전용 |
| `devhub_plugin` | `check`, `list`, `install`, `update`, `autoupdate` | `plugin …` | `install`, `update`는 `confirm` 필요. `autoupdate on／off`는 사용자가 명시했을 때만 |
| `devhub_ai` | `status`, `enable`, `disable`, `revoke`, `ask` | `ai …` | `status` 외에는 켜기와 동의가 필요. `enable`, `ask`는 `confirm` 필요 |

- 매개변수는 각 도구의 `inputSchema`에 있으며 도구 설명에는 모든 action의 매개변수와 필수 항목이 나열되어 있습니다. 그 action에 해당하지 않는 매개변수는 거부됩니다. 서비스 표기는 CLI와 같습니다(key, port, 프록시 경로, 표시 이름). `here`는 MCP 서버의 cwd(또는 `cwd` 매개변수)에서 worktree를 찾습니다. Claude Code가 stdio 서버를 시작할 때 cwd는 프로젝트 디렉터리입니다. 다른 클라이언트가 그렇지 않다면 `cwd`를 전달하세요.
- **사용자의 동의가 필요한 작업**(서비스와 스택 삭제, `proxy renew`, `tls apply`, `machine stop`, `release`의 `override`, `switch`, `server restart`): CLI의 `--yes`는 MCP에서는 필수 `confirm: true`가 됩니다. 없으면 CLI를 호출하지 않고 결과는 `isError`(`needsConfirm: true`, `exitCode: 8`)입니다. **사용자에게 설명하고 명시적인 동의를 받은 뒤에 전달하세요**. 스스로 덧붙여서는 안 됩니다.
- **의도적으로 제공하지 않는 것**: token 쓰기(`tls apply`의 token은 사용자가 UI에서 입력하며 agent를 거치지 않습니다. `server token`은 대화 기록에 남지 않도록 CLI 전용으로 둡니다), `logs --follow`(MCP는 스트리밍할 수 없으므로 `since`로 폴링), `service show --reveal`(MCP는 항상 마스킹). 이유는 [cli-parity.md](cli-parity.md#제외-항목과-의도적인-차이)에 있습니다.
- **읽기 전용 모드**: `devhub mcp --read-only`는 읽기용 tool과 action만 목록에 보이고 받아들입니다(`devhub_observe`의 `status`/`logs`/`worktrees`, `devhub_service`의 `list`/`show`/`suggest`, `devhub_stack`의 `list`/`show`, `devhub_project`/`devhub_repo`/`devhub_claim`의 `list`, `devhub_proxy`/`devhub_server`의 `status`, `devhub_tls`/`devhub_worktree_init`의 `show`). 다른 action, 예전 tool 이름, `devhub_ai`는 tools/list와 schema에 나오지 않으며 호출하면 모두 거부합니다. `devhub_observe env`, `devhub_config export`, `devhub_observe audit`는 비밀이 아닌 env 값이나 작업 매개변수가 드러나므로 제공하지 않습니다. `logs` 내용은 흔한 형식의 비밀을 먼저 마스킹합니다. 내부적으로 CLI에 `DEVHUB_READ_ONLY=1`도 넘겨 GET만 보냅니다. AI 제안이 agent에 주는 것이 이 모드이며 일반 `devhub mcp`는 그대로입니다.
- 어노테이션: `devhub_observe`, `devhub_ca`, `devhub_config`에는 `readOnlyHint`가 붙고 중지, 삭제, 덮어쓰기 같은 작업이 있는 도구에는 `destructiveHint`가 붙습니다.
- 결과: `structuredContent`는 CLI의 `--json` 출력에 `exitCode`를 더한 것입니다. CLI가 0이 아닌 값으로 종료하면 `isError`가 `true`이고 내용에는 `error`, `conflicts`, `claims`(exit 5일 때는 빼앗지 말고 사용자에게 보고), `logTail`도 들어 있습니다. 잘못된 매개변수도 프로토콜 오류가 아니라 `isError`를 반환합니다.
- 실행 주체는 `mcp:<클라이언트 이름>`(initialize의 `clientInfo.name`에서 가져옴)이며 감사 로그와 UI에는 "mcp: 이름"으로 표시됩니다.
- **하위 호환**: 예전 9개 도구 이름과 매개변수는 계속 동작합니다(`devhub_status`, `devhub_env`, `devhub_logs`, `devhub_restart`, `devhub_start`, `devhub_stop`, `devhub_claim`, `devhub_release`, `devhub_claims`). 다만 `tools/list`에는 더 이상 나열되지 않습니다(`devhub_claim`은 여전히 그룹 도구이며 `action`을 생략하면 이전과 같게 동작). 유일하게 엄격해진 점: `switch`로 worktree를 바꾸려면 이제 `confirm: true`가 필요합니다(원래도 먼저 동의를 받아야 하는 작업이었습니다).
- 도구 호출 하나의 상한은 40분입니다(CLI에는 내부적으로 자체 `timeout`이 있습니다). devhub가 실행 중이 아니면 exit 4를 반환합니다.

**등록**

- Claude Code: plugin의 `.mcp.json`이 자동으로 등록합니다(`node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs" mcp`). plugin을 설치하면 있으며 `/mcp`로 확인할 수 있습니다.
- Codex(0.147.0 무렵부터): plugin 루트의 `mcp.json`이 자동으로 등록합니다(`${PLUGIN_ROOT}`. 루트의 `plugin.json`과 함께). 더 오래된 버전에서만 수동 등록이 필요합니다: `codex mcp add devhub -- node <plugin 디렉터리>/bin/devhub.mjs mcp`.
- Antigravity: plugin의 `mcp_config.json`이 자동으로 등록합니다(`${PLUGIN_ROOT}`). 도구 이름에는 plugin 접두사가 붙습니다. `agy plugin list`로 확인할 수 있습니다.
- Codex와 Antigravity는 stdio 서버를 plugin 디렉터리를 cwd로 시작합니다. `here`를 쓸 때는 `cwd` 매개변수를 전달하세요.
- 다른 클라이언트: 그 MCP 설정에 명령 `node`, 인자 `["<plugin 또는 clone 디렉터리>/bin/devhub.mjs", "mcp"]`를 추가합니다.
- plugin이 없을 때: clone한 뒤 `npm link`를 하고 명령은 `devhub`, 인자는 `["mcp"]`를 씁니다.

**구현상의 트레이드오프**: 서버는 MCP의 stdio 프로토콜(initialize, ping, tools/list, tools/call, 약 200줄)을 직접 구현하며 공식 `@modelcontextprotocol/sdk`를 런타임 의존성으로 들이지 않습니다. 그것은 express, hono, zod 등 수십 개의 패키지를 끌어오는데, git에서 설치한 plugin은 `npm install`을 실행하지 않으므로 CLI와 plugin은 의존성 없이 바로 실행할 수 있어야 하기 때문입니다. 공식 SDK는 devDependency로만 두며 `test/mcp.test.mjs`가 그 클라이언트로 모든 그룹 도구를 실제로 호출해 프로토콜 호환성을 확인합니다.

## skill과 MCP를 함께 두는 이유

skill과 CLI의 조합은 셸을 실행할 수 있는 모든 agent에서 동작합니다. MCP는 스키마가 있는 구조화된 도구 호출을 제공하며 이제 CLI와 같은 기능을 포괄합니다(제외 항목은 위 참고). 둘 다 같은 CLI 로직을 거칩니다.

- **MCP가 있는 클라이언트에서는 MCP를 우선**하세요(매개변수에 스키마가 있고 오류와 동의가 필요한 작업에 구조화된 응답이 있음). CLI는 대체 수단으로 씁니다: 클라이언트에 MCP가 없거나, MCP가 연결되지 않았거나, MCP가 일부러 빼 둔 일(`logs --follow`, `--reveal`)을 해야 할 때.
- **같은 agent에서 MCP와 CLI를 섞어 쓰지 마세요**: 둘의 실행 주체가 다르고(MCP는 `mcp:<client>`, CLI는 `agent`이며 이름을 지정하지 않으면 `agent:claude-code`, `agent:codex` 등으로 자동 표시되지만 세션은 여전히 `agent`에서 도출됩니다) claim의 세션은 실행 주체와 worktree에서 도출되므로, MCP로 claim한 서비스를 같은 agent가 CLI로 조작하면 막힙니다(exit 5). 반대도 마찬가지입니다. 꼭 섞어야 한다면 MCP 서버의 환경과 CLI 모두에 같은 `DEVHUB_SESSION`을 설정하세요.
