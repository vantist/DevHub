# 변경 기록

원본은 번체 중국어판([`CHANGELOG.md`](CHANGELOG.md))이며, 이 파일은 그 한국어 번역입니다. 각 버전 제목에는 릴리스 날짜가 붙고, 각 항목 끝에는 해당 커밋 링크가 있습니다.

## 0.21.0 — 2026-12-04

**업그레이드 안내**: 이 버전은 서버 코어를 변경했으므로 플러그인을 업데이트한 뒤 **devhub 서버를 재시작**(헤더의 재시작 필 → "지금 devhub 서버 재시작", 또는 `devhub server restart`)해야 "백엔드가 응답하지 않습니다" 페이지가 자동으로 확인합니다. 관리 대상 서비스와 설정 파일은 영향을 받지 않습니다.

- **"백엔드가 응답하지 않습니다" 페이지에서 시작하고 바로 돌아오기**: "devhub를 열어 서비스 시작"을 누르면 관리 화면에서 "이 worktree로 web을(를) 시작할까요?"라고 묻습니다(지금 선택된 worktree가 미리 선택되어 있고 바꿀 수 있습니다). 확인하면 바로 시작하고 원래 URL(경로와 쿼리 문자열 포함)로 곧바로 돌아갑니다. (#55)
- **"백엔드가 응답하지 않습니다" 페이지가 서비스 시작을 기다림**: 페이지가 직접 서비스 상태를 확인해 진행 상황(시작 대기, 빌드 중, 시작 중)을 보여 주고, 연결되면 바로 서비스를 엽니다. 직접 새로 고칠 필요가 없습니다. 시작에 실패하면 이유와 "Log 보기" 링크를 보여 주고 확인을 멈춥니다. 확인 요청은 프록시가 직접 답하므로 서비스에는 전달되지 않습니다. 간격은 점점 늘어나고, 백그라운드 탭에서는 느려지며, 15분 뒤 멈춥니다. (#55)
- **관리 화면에서 직접 시작해도 돌아감**: 오류 페이지에서 관리 화면으로 온 뒤 확인을 취소하고 서비스 행에서 직접 시작해도, 서비스가 시작되면 원래 페이지로 자동으로 돌아갑니다. 돌아가고 싶지 않으면 "돌아가지 않기"를 누르세요. (#55)
- **보안은 그대로**: 확인과 시작은 관리 화면에서 하며, 관리 API의 교차 사이트 보호, `server.adminViaProxy`, token 설정은 바뀌지 않습니다. 돌아갈 URL은 프록시 도메인과 서비스 host만 허용합니다. 시작 실패의 자세한 이유는 이 컴퓨터의 브라우저에만 표시합니다. (#55)

## 0.20.0 — 2026-12-04

**업그레이드 안내**: 이번 버전은 서버 코어가 바뀌었으므로 플러그인을 업데이트한 뒤 **devhub 서버를 재시작**해야(헤더 "서버 재시작 필요" → "devhub 서버 지금 재시작", 또는 `devhub server restart`) AI 제안을 쓸 수 있습니다. 기능은 **기본값이 꺼짐**이며, 켜지 않으면 이전과 똑같습니다. 관리 중인 서비스와 설정 파일에는 영향이 없습니다.

- **AI 제안(기본값 꺼짐)**: 서비스 편집기, 스택 편집기, 설정 패널에서 "AI 제안"을 누르고 설정 질문을 한 문장으로 입력합니다(예: "이 프로젝트를 devhub에 어떻게 추가하나요?"). devhub가 이 컴퓨터의 Claude Code, Codex, Antigravity에 물어 설명, 단계, 설정 변경 제안을 보여 줍니다. 기본으로 devhub를 시작한 agent를 쓰며 패널에서 바꿀 수 있습니다. 설치되지 않았거나 버전이 오래되었거나 로그인하지 않았으면 어떻게 하면 되는지 알려 줍니다. (#54)
- **동의해야 켜짐**: "설정 → AI 제안"에서 처음 켤 때(그리고 다른 agent로 바꿀 때) 무엇을 하는지 먼저 보여 줍니다: 이 컴퓨터에서 agent CLI 실행, 프로젝트 디렉터리와 시스템 정보를 읽을 수 있음, 그 agent의 사용량 소모, 보내는 데이터. 동의해야 켜지며, 동의는 설정 파일에 저장되고 언제든 철회할 수 있습니다. 꺼져 있거나 동의하지 않았으면 서버 API도 거부합니다. (#54)
- **제안만, 직접 바꾸지 않음**: 각 제안은 diff로 표시됩니다. 원하는 항목을 체크하고 "적용"을 누른 뒤 한 번 더 확인해야 평소의 저장 경로(평소와 같은 검증 포함)로 저장됩니다. agent는 항상 읽기 전용이며 명령을 실행할 수 없고 관련 프로젝트만 봅니다. 보내는 설정은 비밀을 마스킹하며 env 값은 절대 보내지 않습니다. (#54)
- **취소 가능, 한도 있음**: 실행 중에는 경과 시간을 보여 주며 언제든 취소할 수 있습니다. 한 번에 하나, 10분에 최대 10회, 한 번의 타임아웃은 5분입니다. 관리 API는 기본적으로 token이 필요 없으므로 AI 제안을 켤 때 `devhub server token on`을 권장합니다. (#54)
- **CLI와 MCP에서도 사용**: `devhub ai status|enable|disable|revoke|ask`, MCP는 `devhub_ai`. 켜기와 질문 모두 명시적인 동의(`--yes` / `confirm`)가 필요합니다. (#54)

## 0.19.2 — 2026-12-03

**업그레이드 안내**: 이번 버전은 서버 코어가 바뀌었으므로 플러그인을 업데이트한 뒤 **devhub 서버를 재시작**해야(헤더 "서버 재시작 필요" → "devhub 서버 지금 재시작", 또는 `devhub server restart`) port를 점유한 프로세스와 agent의 출처가 표시됩니다. 관리 중인 서비스에는 영향이 없습니다. 재시작 전에 남은 기록에는 새 정보가 없어 지금처럼 actor만 표시합니다.

- **누가 서비스를 쓰고 있는지 보임**: 서비스 행의 상태 아래에 "agent · 14m 전"만 표시되던 것이 이제 "Claude Code · feature/checkout · 14m 전"처럼 어떤 agent인지(CLI가 환경에서 Claude Code, Codex, Antigravity를 자동으로 알아냄)와 어느 worktree에서 왔는지(브랜치 이름으로 표시)를 보여 줍니다. claim(🔒)도 같습니다. 마우스를 올리면 worktree 전체 경로, session, claim 시각을 볼 수 있습니다. 자동 인식은 session을 바꾸지 않으므로 업그레이드 전의 claim은 그대로 유효합니다. (#52)
- **「사용 중」에 port를 점유한 프로세스 표시**: devhub 밖의 프로세스가 port를 점유하면 상태 아래에 pid, 프로세스 이름, 작업 디렉터리가 속한 worktree를 표시하므로 어떤 프로세스인지 직접 찾지 않아도 됩니다(Windows는 pid와 이름만). (#52)
- **서비스 행에서 사이트 바로 열기**: 서비스가 실행 중이면 작업 열에 「열기」가 있어 새 탭에서 엽니다. 프록시 경로가 있고 프록시가 수신 중이면 프록시 URL(HTTPS 우선), 아니면 `http://localhost:<port>/`를 엽니다. (#52)

## 0.19.1 — 2026-12-01

**업그레이드 안내**: 관리 화면만 바뀌므로 **devhub 서버를 재시작할 필요가 없습니다**. 플러그인을 업데이트한 뒤 관리 페이지를 새로고침하면 헤더에 "서버 재시작 필요"와 "devhub 서버 지금 재시작"이 나타납니다. 새로고침해도 보이지 않으면(예: 실행 중인 서버가 오래되어 코어가 다른 경우) 터미널에서 `devhub server restart`를 한 번 실행하세요. 그 뒤로는 화면에서 바로 재시작할 수 있습니다. 관리 중인 서비스, 설정 파일, 이미 열려 있는 에이전트 세션에는 영향이 없습니다.

- **새 버전을 설치하면 재시작 버튼이 항상 나타남**: 플러그인은 최신 버전으로 업데이트했지만 실행 중인 devhub 서버가 아직 이전 버전일 때(예: 실행 중 0.17.0, 설치됨 0.19.0), 두 버전의 코어가 같다는 이유로 헤더에 "서버 재시작 필요"가 나타나지 않았고, 버전 태그에는 재시작이 필요하다고 쓰여 있는데 누를 버튼이 없었습니다. 이제 설치된 버전이 실행 중인 버전과 다르면 헤더에 "서버 재시작 필요"가 나타나고, 그 팝오버와 버전 태그의 팝오버 모두에 "devhub 서버 지금 재시작"이 표시됩니다. (#51)
- **버전 태그에서 다른 에이전트도 업데이트**: Codex나 Antigravity 플러그인이 오래되었으면 버전 태그의 팝오버에서 선택한 뒤 "업데이트 후 재시작"(재시작이 필요 없으면 "선택 항목 업데이트")을 누를 수 있습니다. 업데이트가 끝나면 devhub 서버를 재시작할지 묻습니다. (#51)

## 0.19.0 — 2026-12-01

**업그레이드 안내**: npm 설치 도구와 문서를 추가했을 뿐이므로 **devhub 서버를 재시작할 필요가 없습니다**. 설치된 plugin은 그대로 쓸 수 있으며, 관리 중인 서비스, 설정 파일, 이미 열려 있는 agent 세션에는 영향이 없습니다.

- **명령 한 줄로 devhub plugin 설치**: `npx @vantist/devhub install`을 실행하면 PATH에서 Claude Code(`claude`), Codex(`codex`), Antigravity(`agy`)를 찾아, 찾은 각 agent에 공식 plugin 설치 명령을 실행합니다. 찾지 못한 agent는 건너뛰고 안내를 표시합니다. `--claude`, `--codex`, `--agy`로 지정한 agent에만 설치할 수 있고, `--dry-run`은 실행할 명령을 보여 주기만 합니다. (#50)
- **업데이트와 제거도 같은 방식**: `npx @vantist/devhub update`, `npx @vantist/devhub uninstall`은 각 agent의 공식 업데이트·제거 명령을 실행합니다. 설치 도구는 agent 설정 파일을 전혀 수정하지 않으며 의존 패키지나 설치 스크립트가 없습니다. plugin과 같은 버전으로 배포되고, npm provenance로 빌드 출처를 확인할 수 있습니다. (#50)

## 0.18.1 — 2026-12-01

**업그레이드 안내**: 문서 사이트를 추가하고 문서 링크를 갱신했을 뿐이므로 **devhub 서버를 재시작할 필요가 없습니다**. 이미 열려 있는 관리 UI는 페이지를 새로고침하면 적용됩니다. 관리 중인 서비스, 설정 파일, 이미 열려 있는 agent 세션에는 영향이 없습니다.

- **문서 사이트 추가**: <https://devhub.vantist.dev/docs/>에서 번체 중국어, English, 일본어, 한국어 네 언어의 문서를 볼 수 있습니다. 내용은 GitHub의 `docs/`와 같은 것이며 전체 텍스트 검색, 다크 모드, 각 페이지의 "이 페이지 편집" 링크가 있습니다. 홈페이지 내비게이션에도 "문서"가 추가되었습니다. (#49)
- **일본어와 한국어 문서 완성**: 설치, UI 사용 안내, 설정 레퍼런스, HTTPS 리버스 프록시, agent에서 사용하기, CLI 대응표, Windows, 문제 해결 등 12개 문서 모두에 일본어판과 한국어판이 생겼습니다. 기술 용어, 명령, 코드는 원문 그대로입니다. 일본어와 한국어 페이지는 영어 페이지와 같은 영어 UI 스크린샷을 씁니다. (#49)
- **UI와 홈페이지의 문서 링크를 문서 사이트로 변경**: 관리 UI의 "worktree 소스 없음" 설명에 있는 문서 링크는 이제 문서 사이트의 해당 언어 페이지를 엽니다(일본어와 한국어 UI는 지금까지 영어 문서로 연결되었습니다). README, 홈페이지, "agent에게 부탁하는 방법" 페이지의 문서 링크도 문서 사이트 URL로 바뀌었습니다. (#49)

## 0.18.0 — 2026-12-01

**업그레이드 안내**: agent 안내문, CLI, MCP, SessionStart 힌트만 바뀌었으므로 **devhub 서버를 재시작할 필요가 없습니다**. 이미 열려 있는 agent 세션은 다시 열면 새 힌트와 안내문이 적용됩니다.

- **agent는 포트를 바꾸지 않고 worktree를 전환합니다**: skill, MCP 설명, CLI 도움말에 devhub가 로컬 서버를 관리하며 서비스마다 인스턴스는 하나뿐이라고 명시했습니다. 서비스가 이미 다른 worktree(또는 메인 checkout)에서 실행 중이면 `devhub status`에 위치가 표시됩니다. agent가 자신의 worktree에서 확인할 때는 `devhub restart --here`로 서비스를 전환하고, 끝나면 `release`로 다른 사람이 되돌릴 수 있게 합니다. 두 번째 서버를 띄우거나 포트를 바꾸지 않습니다. 다른 세션이 점유한 서비스나 스택이 다른 worktree에서 쓰는 서비스는 예전처럼 빼앗거나 강제 전환하지 않고 멈춰서 보고합니다. (#47)
- **세션 시작 시 이 프로젝트가 devhub로 관리된다고 안내**: devhub가 실행 중이고 현재 디렉터리의 프로젝트에 서비스가 있으면 각 서비스의 key, 포트, 실행 중인 worktree를 보여 주고 테스트 전에 `devhub restart --here`를 쓰도록 안내합니다. devhub가 실행 중이 아니거나 조회할 수 없으면 아무것도 추가하지 않습니다. Claude Code와 Antigravity 모두 적용됩니다. (#47)
- **새 명령 `devhub service suggest`: 아직 devhub에 없는 프로젝트 감지**: 읽기 전용으로 현재 프로젝트를 살펴 후보 서비스마다 미리 채운 설정(key, cwd, cmd, 포트, 경로, 상태 확인, envFile, 의존성 설치 단계), 근거, 신뢰도를 보여 주며 설정은 쓰지 않습니다. Node(Vite, Next, Nuxt, Astro, SvelteKit, Angular, Express 등, `.env`의 `PORT` 포함), .NET(`launchSettings.json`), Python(Django, FastAPI, Flask), compose 파일, Procfile을 지원합니다. MCP에서는 `devhub_service`의 `suggest`입니다. (#47)
- **세션 시작 시 미등록 웹 프로젝트 추가 제안**: git 저장소이고 devhub가 실행 중이며 서비스가 하나도 없고 웹 프로젝트로 보이면, 서버를 띄워 확인해야 할 때 먼저 `service suggest`를 실행해 미리 채운 설정을 보여 주고 추가할지 묻도록 agent에 안내합니다. `service add`는 확인 후에만 실행되며 확인 없이는 추가되지 않습니다. (#47)
## 0.17.0 — 2026-12-01

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 관리 화면에 "재시작 필요"가 표시되며 "지금 재시작"을 누르면 됩니다. 설정 파일은 변환되지 않으며, 이미 열려 있는 agent 세션에도 영향이 없습니다.

- **소스 디렉터리를 정리했습니다(동작은 그대로)**: 루트에 흩어져 있던 40여 개의 `.mjs`를 용도별로 `src/server/`, `src/cli/`, `src/shared/`, `src/ui/`로 모았고 `services.example.json`은 `config/`로 옮겼습니다. 기능 변경은 없고 파일 위치만 바뀌었으므로 재시작이 한 번 필요합니다. (#45)
- **clone에서 실행하는 방법은 그대로입니다**: 루트에 `devhub.mjs`를 남겨 두었으므로 `node devhub.mjs`, `npm start`, `npm link`의 `devhub` 명령, 각 agent의 플러그인·MCP·SessionStart hook 설정이 그대로 동작하며 명령이나 문서를 고칠 필요가 없습니다. (#45)
- **업데이트해도 실행 중인 이전 서버는 깨지지 않습니다**: 이전 구조로 실행 중인 devhub 서버는 자신의 실행 복사본을 계속 사용하며, 재시작하기 전까지 영향을 받지 않습니다. (#45)

## 0.16.1 — 2026-12-01

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 변환되지 않으며, 이미 열려 있는 agent 세션에도 영향이 없습니다.

- **"새 버전 x.y.z" 배지에 "업데이트 후 재시작" 버튼이 생겼습니다**: 팝오버에 이 컴퓨터의 각 agent에 설치된 devhub(Claude Code, Codex, Antigravity, git clone에서 실행 중이면 그 clone)와 버전이 나열되고, 서버가 사용 중인 항목과 "오래됨" 항목이 표시됩니다(예전 버전에 머문 Antigravity도 이제 보입니다). 선택한 뒤 "업데이트 후 재시작"을 누르면 실행할 명령을 페이지에서 확인하고, 각 단계의 진행 상황과 출력 요약을 보여 줍니다. 서버가 사용하는 소스의 업데이트가 끝나고 새 버전이 준비되면 곧바로 "devhub 서버 지금 재시작" 확인으로 이어집니다. (#44)
- **대신 실행하는 것은 각 agent의 공식 업데이트 명령입니다**: Claude Code와 Codex의 플러그인 업데이트, Antigravity 재설치, git clone의 `git pull --ff-only`. agent 설정 파일은 수정하지 않고 권한도 상승시키지 않으며, 선택한 agent만 업데이트합니다. Claude 앱만 설치되어 `claude` 명령이 없으면 앱에서 `/plugin`으로 업데이트하라고 안내합니다. 어느 단계가 실패해도 원인과 수동 방법을 보여 주며, 다른 agent에는 영향이 없고 멈춘 채로 남지도 않습니다. 작업은 감사 기록에 남습니다. (#44)
- **CLI와 MCP도 같은 기능을 제공합니다**: `devhub plugin list`로 각 agent의 플러그인 상태를 보고, `devhub plugin update <agent> --yes`(또는 `--all`)로 업데이트를 대신 실행합니다. MCP에서는 `devhub_plugin`의 `list`와 `update`(사용자 동의 필요)이며, agent는 devhub 업데이트를 요청받았을 때만 사용합니다. [관리 화면에서 플러그인 업데이트](docs/en/agents.md#updating-plugins-from-the-admin-ui)(영어)를 참고하세요. (#44)

## 0.16.0 — 2026-12-01

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 변환되지 않으며, 이미 열려 있는 agent 세션에도 영향이 없습니다.

- **서비스의 worktree가 삭제되면 먼저 알림**: 서비스는 계속 실행 중인데 속한 worktree가 삭제되었거나 Orca·`repos` 목록에서 사라진 경우, 서비스 행과 프로젝트 행의 worktree 드롭다운이 주황색이 되고 "worktree 삭제됨"이 표시되며(마우스를 올리면 설명), 헤더에 "삭제된 worktree의 서비스 N개" 알약이 나타납니다. 드롭다운을 열어 보지 않아도 알 수 있습니다. worktree 출처를 일시적으로 읽지 못할 때는 잘못 알리지 않고, 디렉터리가 없으면 항상 삭제된 것으로 봅니다. (#43)
- **한 번에 전환하거나 중지**: 경고 행의 "전환 후 재시작…"은 다시 시작할 worktree(기본은 메인 checkout)를 확인한 뒤 재시작하고, 프로젝트 행은 영향받는 서비스를 한꺼번에 처리하며 중지도 할 수 있습니다. agent가 점유한 서비스는 이전처럼 덮어쓰기 확인이 필요합니다. 전환과 중지는 원래 worktree가 삭제되었다는 표시와 함께 [활동 기록](docs/en/usage.md#activity-log)에 남습니다. (#43)
- **agent도 확인 가능**: `devhub status`(텍스트와 `--json`의 `worktreeMissing`), MCP의 `devhub_observe status`, 세션 시작 안내가 이 상황을 알려 주며, `devhub restart <서비스> --worktree <경로>`로 전환하거나 `devhub stop`으로 중지하기 전에 사용자에게 먼저 물어보도록 안내합니다. skill에도 처리 방법을 추가했습니다. (#43)

## 0.15.9 — 2026-12-01

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 변환되지 않으며, 이미 열려 있는 agent 세션에도 영향이 없습니다.

- **Windows에서 devhub 서버를 시작·재시작해도 아무 일도 일어나지 않던 간헐적 문제 수정**: devhub 서버를 백그라운드로 띄울 때(`devhub server start`, UI의 지금 재시작) Windows에서는 부모 프로세스가 `server.log`를 연 채로 있어, WMI로 만든 cmd.exe가 파일 공유 충돌로 열지 못하고 명령 전체가 아무 메시지 없이 실행되지 않는 경우가 있었습니다. 시작 시간 초과나 이유를 알 수 없는 재시작 실패로 나타났습니다. 이제 첫 메시지를 쓰고 바로 파일을 닫은 뒤 cmd.exe에 넘깁니다. (#42)
- **`--wait-claim`이 보고하는 `waitedMs`를 실제 대기 시간으로 변경**: 이전에는 각 sleep만 합산하고 재시도 요청에 걸린 시간을 빼서, 서버가 바쁘면 실제보다 짧게 나왔습니다. 이제 요청을 보낸 때부터 획득하거나 포기할 때까지 잽니다. (#42)

## 0.15.8 — 2026-12-01

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 변환되지 않으며, 이미 열려 있는 agent 세션에도 영향이 없습니다.

- **서비스 편집기의 경로 필드를 바로 선택할 수 있습니다**: 작업 디렉터리, envFile, copy, 시작 전 단계의 작업 디렉터리, compose 파일, build context 옆에 "선택…" 버튼이 생겼습니다. devhub를 실행 중인 컴퓨터에서 기본 대화 상자가 열리며, 해당 서비스 프로젝트에서 현재 선택된 worktree(없으면 메인 checkout)의 루트에서 시작합니다. 선택한 경로는 필드가 요구하는 상대 경로로 자동 변환되고, 프로젝트 밖은 이유와 함께 거부됩니다. 직접 입력도 가능하며, 기본 대화 상자를 쓸 수 없으면 이유를 알리고 직접 입력하도록 안내합니다. worktree 초기화 페이지의 copy와 deps 디렉터리도 같습니다. (#41)
- **모든 경로 필드의 라벨에 기준을 명시했습니다**: 작업 디렉터리와 envFile은 프로젝트 루트 기준, 서비스 단위 copy는 해당 서비스의 작업 디렉터리 기준(작업 디렉터리 밖은 `/`로 시작해 기록), 프로젝트를 선택하지 않은 compose 파일과 context는 절대 경로입니다. 작업 디렉터리를 바꿀 때 그것을 기준으로 한 copy 항목이 있으면 편집기가 다시 확인하도록 알려 줍니다. (#41)
- **서비스의 `path`를 UI에서 "프록시 경로(URL 접두사)"로 표시합니다**: HTTPS 프록시가 해당 서비스로 전달할 때 쓰는 URL 접두사(예: `/myapp-api`)이며 파일 경로가 아니라는 점을 필드 힌트에도 설명합니다. 설정 파일의 필드 이름은 그대로입니다. (#41)
- **설정 패널의 직접 준비한 인증서 파일·개인 키 파일·인증서 디렉터리도 선택할 수 있고 탐색기／Finder에서 볼 수 있습니다**: 선택한 경로는 홈 디렉터리 아래여야 하며 저장할 때와 같은 검증을 거칩니다. UI의 경로 전체 목록은 [사용 안내](docs/en/usage.md#path-fields-and-browse)를 참고하세요. (#41)

## 0.15.7 — 2026-12-01

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 변환되지 않으며, 이미 열려 있는 agent 세션에도 영향이 없습니다.

- **프록시의 “no route” 응답을 알기 쉬운 페이지로 변경**: 서비스가 없는 경로를 브라우저로 열면(주소를 잘못 입력했거나 서비스를 아직 추가하지 않은 경우 등) `no route` 한 줄 대신 안내 페이지가 표시됩니다. 현재 설정된 서비스 경로와 상태(클릭 가능), 관리 화면을 여는 버튼, 서비스 추가 방법을 보여 줍니다. `/`를 서비스에 할당했다면 영향이 없으며, 서비스가 있으면 그 서비스가 응답합니다. curl 같은 브라우저가 아닌 요청은 이전처럼 짧은 텍스트와 404를 받습니다. (#40)
- **프록시 오류 페이지(서비스 미시작·연결 불가)도 브라우저 언어에 맞춰 번체 중국어·영어·일본어·한국어로 표시**: 이전에는 번체 중국어뿐이었습니다. 관리 화면과 같은 스타일이며, 페이지는 자체 완결형(외부 리소스 없음)이고 port 외의 설정 값은 표시하지 않습니다. (#40)
- **`/`를 처리하는 서비스가 없으면 도메인 첫 페이지에서 관리 화면이 열립니다**: 도메인과 HTTPS를 설정한 뒤 `https://<도메인>/`을 열면 관리 화면 `/devhub/`로 리디렉션됩니다. “프록시 도메인으로 관리 화면 열기 허용”을 꺼 두었다면 켜는 방법을 설명하는 페이지가 표시되고, 당분간 `http://127.0.0.1:4999`를 쓸 수 있다고 안내합니다. `/`를 서비스에 할당한 경우에는 달라지지 않습니다. (#40)
- **HTTPS 프록시를 사용할 수 있게 되면 관리 화면이 프록시 도메인 사용을 안내합니다**: `http://127.0.0.1:4999`로 관리 화면을 열었을 때 프록시가 동작 중이고 인증서가 유효하면 헤더 아래에 새 주소와 원클릭 버튼이 표시됩니다. 프록시를 통한 열기가 아직 허용되지 않았다면 장단점을 설명한 뒤 “허용하고 열기”를 제공합니다. 닫을 수 있고(브라우저별로 기억), 이미 프록시 도메인으로 열었거나 인증서 오류·프록시 이상이 있으면 표시되지 않습니다. (#40)
- **“worktree 소스 없음” 안내를 헤더 알약으로 변경**: 헤더 아래의 긴 주황색 문구 대신 헤더의 “worktree 소스” 알약(이상은 주황, git 소스는 초록, Orca가 정상이면 숨김)으로 바뀌었습니다. 열면 원인과 해결 방법(설정 파일 위치와 가이드 링크 포함)이 표시되고, 처음에는 닫을 수 있는 알림 카드도 나타나며 원인이 바뀌면 다시 표시됩니다. (#40)
- **Windows에서 `orca`를 찾지 못할 때 cmd 원문이 표시되던 문제 수정**: cmd가 “내부 또는 외부 명령으로 인식되지 않습니다”(각 언어)라고 알리면 명령을 찾지 못한 것으로 처리하고 devhub의 4개 언어 안내를 표시합니다. (#40)

## 0.15.6 — 2026-12-01

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 변환되지 않으며, 이미 열려 있는 agent 세션에는 영향이 없습니다. **동작 변경**: DuckDNS의 "A 레코드를 127.0.0.1로 자동 설정"이 이제 기본으로 켜져 있습니다(`tls.duckdnsSetIp`가 없으면 켜진 것으로 간주). 설정 파일에 `false`를 명시한 경우는 그대로 꺼져 있습니다.

- **DuckDNS A 레코드를 기본으로 자동 설정**: 로컬 개발용 도메인은 항상 `127.0.0.1`을 가리키므로, 연결 테스트와 인증서 신청 시 공개 DNS의 A 레코드가 `127.0.0.1`이 아니면 devhub가 설정하고 반영될 때까지 기다린(최대 약 30초) 뒤 이름 확인을 다시 검사합니다. duckdns.org에서 직접 설정할 필요가 없습니다. 이 옵션은 설정 패널의 고급 영역으로 옮겨졌고 기본으로 체크되어 있으며, 해당 서브도메인을 다른 용도로 쓸 때만 끄세요. (#39)
- **연결 테스트가 호스트 이름 확인 실패의 원인을 구분**: 공개 DNS에서 A 레코드를 조회해 "공개 DNS에 A 레코드가 없음", "A 레코드가 `127.0.0.1`이 아님", "공개 DNS는 이미 `127.0.0.1`이지만 이 컴퓨터에서 확인되지 않음"을 구분합니다. 마지막 경우에는 로컬 DNS에 직접 물어, A 레코드를 설정하기 전에 조회해 이전의 "레코드 없음" 응답이 아직 캐시되어 있다면(네거티브 캐싱) 몇 분 뒤에 반영되는지와 DNS 캐시를 비우는 명령을 안내하고 hosts 수정은 권하지 않습니다. 계속 확인되지 않고 캐시도 아닌 경우(DNS 리바인딩 방어)에만 hosts 파일 수정을 권합니다(이전에는 원인과 상관없이 권했습니다). (#39)
- **devhub가 DNS를 업데이트하지 않는(못한) 경우 명확히 안내**: 자동 설정을 껐거나, Cloudflare를 쓰거나(A 레코드는 항상 직접 관리), 업데이트에 실패하면 테스트 결과, 설정 패널, 인증서 신청 로그와 오류 메시지에 "devhub는 DNS 레코드를 업데이트하지 않습니다(못했습니다)"와 직접 해야 할 일(duckdns.org 또는 Cloudflare의 DNS → Records에서 설정)을 표시합니다. 자동 설정을 끈 경우 테스트 결과에 한 번만 설정하는 "지금 A 레코드 설정" 버튼이 나타납니다. CLI는 `devhub tls test --set-ip --yes`, MCP는 `devhub_tls test`에 `setIp`와 `confirm`을 붙입니다(외부 DNS를 변경하므로 사용자 동의가 필요합니다). (#39)
- **hosts 파일 경로를 플랫폼별로 표시**: Windows는 `C:\Windows\System32\drivers\etc\hosts`(관리자 권한으로 편집), macOS와 Linux는 `/etc/hosts`(sudo 필요)입니다. 설정 패널, CLI, MCP와 HTTPS 프록시·문제 해결·Windows 문서의 설명이 일치하며 UI는 번체 중국어, 영어, 일본어, 한국어를 지원합니다. (#39)

## 0.15.5 — 2026-12-01

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 변환되지 않으며, 이미 열려 있는 agent 세션에도 영향이 없습니다.

- **각 agent 플러그인 페이지에 작성자와 웹사이트 표시**: Claude Code 플러그인 페이지가 "알 수 없는 개발자" 대신 작성자 vantist를 표시하고, Codex 플러그인 페이지의 "웹사이트"가 "가져올 수 없음" 대신 https://devhub.vantist.dev로 연결됩니다. Antigravity에도 작성자·웹사이트·소스·라이선스를 추가했습니다. 기존 설치는 이 버전으로 업데이트해야 반영됩니다. (#38)
- **업데이트 확인이 저장소 필드로 출처를 판단**: 플러그인 웹사이트가 devhub.vantist.dev를 가리켜도 버전 확인은 계속 GitHub의 DevHub 저장소에서 새 버전을 가져옵니다. (#38)

## 0.15.4 — 2026-12-01

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 변환되지 않으며, 이미 열려 있는 agent 세션에도 영향이 없습니다.

- **Claude 데스크톱 앱만 설치한 Windows에서 관리 화면으로 devhub 서버를 재시작하지 못하던 문제 수정**: 재시작은 PATH에 의존하지 않고 실행 중인 node와 plugin의 절대 경로를 항상 사용합니다. PATH에 `npm`이 없으면 node에 포함된 npm을 사용하고, 둘 다 없으면 원인과 대안을 안내합니다. (#37)
- **재시작에 실패해도 "재시작 중"에서 멈추지 않음**: 재시작 프로세스가 실패하거나 시간 초과되면 잠금을 즉시 해제하고, 관리 화면에 실패 원인(`server.log` 기준)을 표시하며, 감사 로그와 `server.log`에도 기록합니다. 바로 다시 시도할 수 있습니다. (#37)
- **`devhub`, `node`, `claude` 명령이 없는 컴퓨터에서도 agent가 조작 가능**: 시작 힌트, skill, 문서에 PATH에 의존하지 않는 절대 경로 방식과 MCP 대안을 추가하고, Windows 문서에 "Claude 데스크톱 앱만 있는 컴퓨터"를 추가했습니다. `claude` 명령이 없으면 plugin 업데이트 알림은 Claude 앱의 `/plugin` 화면에서 업데이트하도록 안내합니다. (#37)

## 0.15.3 — 2026-12-01

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 변환되지 않습니다. 이번 버전에는 기능 변경이 없으며, 이후 소스 디렉터리 정리를 위한 준비입니다.

- **소스 디렉터리 정리 준비(사용 방법은 그대로)**: 서버, 업데이트 확인, 관리 페이지가 더 이상 모든 프로그램 파일이 루트에 있다고 가정하지 않습니다. 나중에 디렉터리 구조를 정리해도 설치된 버전을 매끄럽게 업그레이드할 수 있고 관리 페이지도 계속 동작합니다. (#36)

## 0.15.2 — 2026-12-01

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 변환되지 않습니다. 재시작하기 전에는 실행 중인 이전 서버가 새 버전 제목 형식을 읽지 못해, 새 버전 알림의 "변경 내용" 영역이 잠시 비어 있다가 재시작 후 다시 표시됩니다.

- **변경 기록을 사용자 중심으로 다시 쓰고 항목마다 출처 링크 추가**: 각 버전 제목에 릴리스 날짜가 붙고, 각 항목이 사용자에게 어떤 영향을 주는지와 해야 할 일(예: 재시작 여부)을 설명하며 해당 커밋 링크를 붙입니다. 아직 병합되지 않은 새 항목은 PR로 연결됩니다. (#33)
- **새 버전 알림과 CLI가 릴리스 날짜와 링크를 표시**: 관리 UI의 "변경 내용"과 `devhub plugin check`가 각 버전의 릴리스 날짜를 보여 주고, 변경 내용 안의 커밋과 PR 링크를 바로 클릭해 열 수 있습니다(DevHub 저장소 안의 링크만 허용). 공식 사이트의 변경 기록 페이지에도 날짜와 커밋 링크가 표시됩니다. (#33)

## 0.15.1 — 2026-12-01

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 변환되지 않으며, 이미 열려 있는 에이전트 세션에도 영향이 없습니다.

- **수정: Windows에서 외부 명령의 오류 메시지가 깨져 보이던 문제**: Orca가 설치되어 있지 않을 때 헤더 안내가 깨져 표시되었습니다(번체 중국어 Windows는 Big5로 오류를 보고하는데 UTF-8로 해석되었습니다). orca, git, podman, docker, glab 같은 외부 명령의 출력이 시스템 인코딩에 맞게 올바르게 표시되며, 서비스 로그와 컨테이너 로그도 마찬가지입니다. macOS와 Linux는 영향이 없습니다. ([`453f2b9`](https://github.com/vantist/DevHub/commit/453f2b9))
- **명령을 찾지 못하면 devhub 자체의 다국어 안내를 표시**: orca 명령을 찾지 못하면 헤더에 "orca 명령을 찾을 수 없습니다. 설치되어 PATH에 있는지 확인하거나 환경 변수 `ORCA_CLI_COMMAND`를 설정하세요"가(4개 언어로) 표시되며, 시스템의 원본 메시지는 더 이상 표시하지 않습니다. ([`453f2b9`](https://github.com/vantist/DevHub/commit/453f2b9))
- **고를 worktree가 없을 때 빈 드롭다운을 표시하지 않음**: worktree 출처가 없거나 해당 프로젝트에 worktree가 없으면 서비스 행, 프로젝트 행("혼합" 포함), 스택 편집기에 "—"가 표시됩니다. worktree가 있을 때의 동작은 그대로입니다. ([`453f2b9`](https://github.com/vantist/DevHub/commit/453f2b9))

## 0.15.0 — 2026-12-01

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 변환되지 않으며, 이미 열려 있는 에이전트 세션에도 영향이 없습니다.

- **수정: 설정 패널에서 DNS 토큰을 입력하고 "적용"을 누르면 입력란이 비워지고 라벨이 계속 "설정 안 됨"으로 표시되던 문제**: env 파일 경로를 비워 두면 적용 전체가 거부되어 토큰이 기록되지 않았습니다. 이제 경로를 비워 두면 기본 경로를 사용하며(기본값은 입력란 아래에 표시), 기록한 뒤 토큰을 다시 읽어 확인합니다. 실패(경로에 쓸 수 없음, 권한, 다시 읽을 수 없음)하면 파일 경로가 포함된 명확한 오류를 보여 주고 입력한 토큰은 다시 시도하기 쉽게 남겨 둡니다. 성공하면 입력란이 비워지고(표시하지 않음) 라벨이 "설정됨"으로 바뀌며 "토큰을 기록했습니다"가 표시되고 패널은 그대로 열려 있습니다. ([`3a88782`](https://github.com/vantist/DevHub/commit/3a88782))
- **env 파일 경로를 선택 가능**: 입력란 옆에 "선택…"이 생겨 devhub를 실행 중인 컴퓨터에서 시스템 파일 선택 대화상자가 열립니다(macOS, Windows, Linux는 `zenity`/`kdialog`). 경로만 가져오고 파일 내용은 읽지 않습니다. 데스크톱이 없거나 프로그램이 없으면 그 사실을 알리고 직접 입력으로 전환합니다. ([`3a88782`](https://github.com/vantist/DevHub/commit/3a88782))
- **저장된 위치를 파일 관리자에서 표시 가능**: 토큰 라벨과 인증서 디렉터리의 경로가 링크가 되어, 클릭하면 Finder/탐색기에서 해당 파일을 보여 줍니다. 열 수 있는 것은 설정에 있는 env 파일과 인증서 디렉터리뿐이며 임의의 경로는 받지 않습니다. ([`3a88782`](https://github.com/vantist/DevHub/commit/3a88782))
- **인증서 디렉터리 표시가 실제와 일치**: 패널에 실제로 쓰는 전체 경로를 표시합니다. 새로 만드는 Windows 설정은 기본적으로 인증서를 토큰 파일과 같은 `%APPDATA%\devhub`에 둡니다. **기존 설정은 바뀌지 않습니다**(이미 `~/.config/devhub/certs`를 쓰는 Windows 사용자는 인증서 위치가 그대로입니다). ([`3a88782`](https://github.com/vantist/DevHub/commit/3a88782))
- **DuckDNS 전용 항목을 명시**: "신청 전에 A 레코드를 127.0.0.1로 설정"과 "TXT 리졸버" 제목에 "DuckDNS 전용"을 붙였습니다. ([`3a88782`](https://github.com/vantist/DevHub/commit/3a88782))

## 0.14.0 — 2026-12-01

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 변환되지 않으며, 이미 열려 있는 에이전트 세션에도 영향이 없습니다.

- **관리 UI가 번체 중국어, 영어, 일본어, 한국어를 지원합니다**: 헤더의 언어 메뉴로 새로고침 없이 바로 전환됩니다. 기본값은 브라우저 언어를 따르며, 선택한 언어는 브라우저에 기억됩니다. 서버가 돌려주는 오류 메시지는 당분간 번체 중국어 그대로입니다(CLI, MCP, API 출력은 변하지 않습니다). ([`609c35d`](https://github.com/vantist/DevHub/commit/609c35d))

## 0.13.1 — 2026-12-01

**업그레이드 안내**: 에이전트가 읽는 설명 문구만 바뀌므로 **devhub 서버를 재시작할 필요가 없습니다**. 이미 열려 있는 에이전트 세션은 다시 열면 새 설명이 반영됩니다.

- **에이전트용 설명을 영어로 새로 작성**: skill, MCP 도구 설명, `/devhub:*` 명령, 시작 시 안내를 영어로 바꿨습니다(에이전트는 영어 지시를 더 안정적으로 따릅니다). CLI 메시지와 사용자 문서는 그대로입니다. ([`c7fffb2`](https://github.com/vantist/DevHub/commit/c7fffb2))
- **skill을 더 간결하게**: 본문 파일을 128줄에서 94줄로 줄이고, 자세한 내용은 참조 파일로 나눠 에이전트가 필요할 때만 읽도록 했습니다. ([`c7fffb2`](https://github.com/vantist/DevHub/commit/c7fffb2))
- **에이전트가 덜 물어봅니다**: 사용자 승인이 필요한 작업에서만 확인하고, 나머지(재시작, claim, 로그 읽기, `env` 등)는 에이전트가 알아서 처리합니다. ([`c7fffb2`](https://github.com/vantist/DevHub/commit/c7fffb2))
- **MCP 도구 설명을 더 간결하게**: 동작, 매개변수, 종료 코드는 변하지 않습니다. ([`c7fffb2`](https://github.com/vantist/DevHub/commit/c7fffb2))

## 0.13.0 — 2026-12-01

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 변환되지 않으며, 기존 설정 파일도 그대로 동작합니다.

- **스택과 프로젝트의 "모두 시작/재시작/중지"를 병렬로 실행**: 서로 의존하지 않는 서비스는 동시에 시작하므로 더 빠릅니다. 중지와 재시작은 역방향 의존 순서(하위가 먼저)로 진행합니다. **동작 변경**: `dependsOn`이 없는 서비스는 더 이상 순서대로 기다리지 않습니다. 순서가 필요하면 `dependsOn`을 설정하거나 `stackConcurrency`를 `1`로 설정해 하나씩 실행하던 방식으로 되돌리세요. ([`ecd8c91`](https://github.com/vantist/DevHub/commit/ecd8c91))
- **실패는 하위 서비스에만 영향**: 어떤 서비스의 시작이 실패하면 그에 의존하는 서비스는 시작되지 않고 이유와 함께 `blocked`로 표시되며, 관련 없는 서비스는 평소처럼 완료됩니다. CLI와 MCP의 종료 코드와 출력 형식은 변하지 않습니다. ([`ecd8c91`](https://github.com/vantist/DevHub/commit/ecd8c91))
- **새 설정 `stackConcurrency`**: 동시에 시작할 서비스 수의 상한(기본 4)으로, 큰 스택이 컴퓨터에 과부하를 주지 않게 합니다. [설정 레퍼런스](docs/en/configuration.md#field-reference)와 [사용 가이드](docs/en/usage.md#stacks)를 참고하세요. ([`ecd8c91`](https://github.com/vantist/DevHub/commit/ecd8c91))

## 0.12.1 — 2026-12-01

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 변환되지 않습니다. 이미 열려 있는 에이전트 세션은 다시 열면 새 MCP와 CLI 설명이 반영됩니다.

- **헤더에 항상 버전 라벨 표시**: devhub 제목 옆에 실행 중인 버전(예: `v0.12.1`)이 항상 표시됩니다. 클릭하면 설치된 버전(실행 중인 버전과 다르면 재시작이 필요하다고 표시)과 해당 버전의 GitHub Release 및 변경 기록 링크가 나타납니다. 버전 확인을 끈 경우(`DEVHUB_NO_UPDATE_CHECK=1`)에도 라벨은 표시됩니다. ([`9aab6a7`](https://github.com/vantist/DevHub/commit/9aab6a7))
- **새 버전 알림에 변경 내용 표시**: "새 버전"과 "서버 재시작 필요" 알림에 현재 버전부터 새 버전까지 각 버전의 요점을 나열하고, 재시작이 필요한 버전을 표시하며, 전체 내용을 펼칠 수 있고, 공식 사이트의 변경 기록 링크도 붙습니다. 변경 기록을 가져오지 못하면 그 영역만 표시되지 않으며 다른 기능에는 영향이 없습니다. ([`9aab6a7`](https://github.com/vantist/DevHub/commit/9aab6a7))
- **CLI와 MCP에서도 변경 내용 확인**: `devhub plugin check`는 새 버전이 있으면 각 버전의 요점과 변경 기록 링크를 보여 줍니다. `--lang en`은 영어판, `--json`은 전체 내용을 제공합니다. ([`9aab6a7`](https://github.com/vantist/DevHub/commit/9aab6a7))
- **대화상자의 제목과 버튼 줄 고정**: 서비스 편집기, 스택 편집기, worktree 초기화, 설정처럼 내용이 많은 대화상자에서 제목과 하단 버튼이 스크롤로 사라지지 않고 가운데 영역만 스크롤됩니다(모바일 브라우저에서도 동일). ([`9aab6a7`](https://github.com/vantist/DevHub/commit/9aab6a7))

## 0.12.0 — 2026-11-30

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 변환되지 않으며, 이미 열려 있는 에이전트 세션에도 영향이 없습니다.

- **관리 UI에서 devhub 서버를 바로 재시작**: "서버 재시작 필요" 알림에 "지금 devhub 서버 재시작" 버튼이 생겼습니다. 먼저 확인을 거치며(재시작되는 것은 devhub 서버뿐이고, 관리 중인 서비스는 영향을 받지 않으며, 프록시와 UI가 몇 초 끊깁니다), 끝나면 페이지가 자동으로 다시 로드됩니다. 90초가 지나면 `devhub server status` 실행과 `server.log` 확인을 안내합니다. `devhub server` 명령으로 시작하지 않은 서버에서는 이 버튼을 쓸 수 없으니, 직접 중지한 뒤 `devhub server start`를 실행하세요. CLI와 MCP에는 원래 `server restart`가 있습니다. 대응표는 [CLI와 UI 기능 대응](docs/en/cli-parity.md)을 참고하세요. ([`55691bb`](https://github.com/vantist/DevHub/commit/55691bb))

## 0.11.2 — 2026-11-30

**업그레이드 안내**: 문구만 바뀌므로 **devhub 서버를 재시작할 필요가 없습니다**.

- **제품 포지셔닝을 다시 설명**: 홈페이지, README, 각 plugin 설명을 "AI 에이전트 기반 개발을 위한 로컬 개발 도구"로 바꾸고, 시작 가이드에 "정시 자동 재시작"과 "초기화 후 명령 실행" 예시 문장을 추가했습니다. 기능 자체는 바뀌지 않았습니다. ([`786552c`](https://github.com/vantist/DevHub/commit/786552c))

## 0.11.1 — 2026-11-30

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 변환되지 않습니다. UI를 새로고침하면 새 표시를 볼 수 있습니다. 이미 열려 있는 에이전트 세션은 다시 열면 새 MCP와 CLI 설명이 반영됩니다.

- **DNS 공급자 토큰은 항상 사용자가 UI에서 입력하며 에이전트는 다루지 않습니다**: 설정 패널의 Cloudflare, DuckDNS 토큰 입력란에 "여기에서만 입력하세요. 대화에 붙여넣지 마세요"라고 표시했습니다. MCP와 문서도 토큰이 필요하면 에이전트가 사용자에게 관리 UI(설정 → 인증서 Let's Encrypt → DNS 공급자)에서 입력해 달라고 요청하도록 안내합니다. ([`5db62ff`](https://github.com/vantist/DevHub/commit/5db62ff))
- **누락되거나 거부될 때 입력 위치를 메시지로 안내**: 토큰을 찾을 수 없거나, Cloudflare가 401/403을 반환하거나, DuckDNS가 거부하면 인증서 신청, `tls test`, `proxy status`의 오류 메시지에 입력 위치가 함께 표시됩니다. 메시지에 토큰은 포함되지 않습니다. ([`5db62ff`](https://github.com/vantist/DevHub/commit/5db62ff))
- **두 종류의 토큰을 구분**: CLI의 `--token-stdin`, `--token-file`, `--clear-token`은 계속 사용할 수 있고(사용자가 직접 터미널에서 쓰는 용도이며 에이전트는 대신 실행하지 않습니다), 관리 API 토큰(`devhub server token`)은 별개입니다. ([`5db62ff`](https://github.com/vantist/DevHub/commit/5db62ff))
- **문서 수정**: 설정 패널 스크린샷을 갱신하고, [HTTPS 리버스 프록시](docs/en/https-proxy.md#settings-panel)의 "TLS 설정은 CLI에서 쓸 수 없다"는 실제와 다른 설명을 바로잡았습니다. ([`5db62ff`](https://github.com/vantist/DevHub/commit/5db62ff))

## 0.11.0 — 2026-11-30

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 시작할 때 자동으로 변환됩니다(먼저 `.bak-<시각>`으로 백업하며, 선택 필드만 추가되고 데이터는 그대로입니다). 변환 후에는 더 오래된 devhub가 그 파일을 열 수 없습니다. 이미 열려 있는 에이전트 세션은 다시 열면 새 MCP와 CLI 설명이 반영됩니다.

- **worktree 초기화에서 복사와 의존성 처리 뒤에 명령을 실행할 수 있습니다(`run`)**: 복사할 수 없는 로컬 전용 설정을 처리하기 위한 것으로, 예를 들어 git이 추적하지만 메인 체크아웃에서 로컬로 수정한 파일입니다(새 worktree에는 git 버전이 들어가 프런트엔드가 빈 화면이 됩니다). worktree마다 모두 성공한 뒤에 기록하고 한 번만 실행하며, `worktree-init apply --force`로 다시 실행합니다. 명령 하나라도 실패하면 서비스가 시작되지 않고 이유가 서비스 로그에 기록되며 다음 시작 때 다시 시도합니다. 프로젝트 단위와 서비스 단위로 설정할 수 있고, "worktree 초기화" 설정 페이지와 서비스 편집기 모두에 `run` 입력란이 있습니다. 규칙과 예시는 [worktree 초기화](docs/en/configuration.md#worktree-initialization)를 참고하세요. ([`209aee7`](https://github.com/vantist/DevHub/commit/209aee7))

## 0.10.0 — 2026-11-30

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 시작할 때 자동으로 변환됩니다(먼저 `.bak-<시각>`으로 백업하며, 선택 필드만 추가되고 데이터는 그대로입니다). 변환 후에는 더 오래된 devhub가 그 파일을 열 수 없습니다. 이미 열려 있는 에이전트 세션은 다시 열면 새 MCP와 CLI 매개변수가 반영됩니다.

- **서비스 정시 재시작**: 서비스에 선택 필드 `restartAt`(매일 고정 시각, 예: `["04:00", "13:30"]`)이 생겼습니다. 라이선스가 매일 만료되는 개발 서버 등에 유용합니다. 실행 중인 서비스만 재시작하고, 에이전트가 claim한 서비스는 건너뛰며, 컴퓨터가 잠자기 중이었거나 devhub가 실행 중이 아니어서 놓친 시각은 만회하지 않습니다. 자동 재시작과 건너뜀은 모두 활동 로그에 기록되고 서비스 행에 "다음 재시작"이 표시됩니다. 규칙은 [정시 재시작](docs/en/configuration.md#scheduled-restart)을 참고하세요. ([`b5c5b4b`](https://github.com/vantist/DevHub/commit/b5c5b4b))
- **UI, CLI, MCP 어디서든 설정 가능**: 서비스 편집기에 "정시 재시작" 영역이 생겼습니다. CLI는 `devhub service restart-at <서비스> [list|add|remove|set|clear] [HH:MM ...]`, MCP는 `devhub_service`의 `restart-at`을 사용하며 설정은 즉시 적용됩니다. 에이전트용 사용법은 [에이전트용 가이드](docs/en/agents.md#scheduled-restart-for-agents)를 참고하세요. ([`b5c5b4b`](https://github.com/vantist/DevHub/commit/b5c5b4b))

## 0.9.3 — 2026-11-30

**업그레이드 안내**: 관리 UI만 바뀌므로 **devhub 서버를 재시작할 필요가 없습니다**. 페이지를 새로고침하세요.

- **서비스 표의 행 강조**: 스택 행, 스택 안의 서비스 행, 단독 서비스 행에 마우스를 올리면 그 행의 배경색이 살짝 바뀌어 현재 위치를 알아보기 쉽습니다. 행 안의 버튼에 키보드 포커스가 있을 때도 같은 표시가 나타나며, 터치 기기에서는 강조가 계속 남지 않습니다. ([`54cf510`](https://github.com/vantist/DevHub/commit/54cf510))

## 0.9.2 — 2026-11-30

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 변환되지 않으며, 이미 저장한 프로젝트 단위 설정도 그대로 적용됩니다.

- **worktree 초기화의 "제안 가져오기"가 서비스 단위를 우선**: 단일 서비스에만 속한 설정 파일(예: 해당 서비스 폴더의 `appsettings.Development.json`)과 의존성 폴더는 서비스 단위로 제안하고, 프로젝트 단위에는 여러 서비스가 공유하는 항목만 남깁니다. 설정 페이지의 "제안 가져오기"는 서비스 단위 제안을 먼저 각 서비스 행에 두고("저장 대기"로 표시), "저장"을 누르면 함께 기록합니다. ([`0b5ba3b`](https://github.com/vantist/DevHub/commit/0b5ba3b))
- **API, CLI, MCP의 제안 결과에 서비스 단위 항목 추가**: `suggest`에 `serviceProposals`(`service update`로 기록할 수 있습니다)가 추가되었고, `proposal`, `copy`, `deps`에는 프로젝트 단위 항목만 들어갑니다. ([`0b5ba3b`](https://github.com/vantist/DevHub/commit/0b5ba3b))

## 0.9.1 — 2026-11-30

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 시작할 때 자동으로 변환됩니다(먼저 `.bak-<시각>`으로 백업하며, 선택 필드만 추가되고 데이터는 그대로입니다). 변환 후에는 더 오래된 devhub가 그 파일을 열 수 없습니다. 이미 열려 있는 에이전트 세션은 다시 열면 새 MCP와 CLI 매개변수가 반영됩니다.

- **worktree 초기화 제안이 "서비스별"로 변경**: 서비스가 설정된 프로젝트만 대상으로, 저장소 전체의 무시된 파일을 훑는 대신 각 서비스의 폴더와 그 `envFile`로 범위를 좁혀 후보가 크게 줄었습니다. 단일 서비스에는 `devhub worktree-init suggest --service <서비스>`를 사용합니다. ([`74151ac`](https://github.com/vantist/DevHub/commit/74151ac))
- **서비스 단위 worktree 초기화 설정**: 서비스에 선택 항목 `worktreeInit`을 설정할 수 있으며 프로젝트 단위 설정과 병합됩니다(복사 목록은 합집합). 서비스 편집기에 해당 영역이 생겼고 한 번에 "제안 가져오기"도 할 수 있습니다. 기존 설정과 동작은 변하지 않습니다. 규칙은 [worktree 초기화](docs/en/configuration.md#worktree-initialization)를 참고하세요. ([`74151ac`](https://github.com/vantist/DevHub/commit/74151ac))
- **worktree 초기화 전용 설정 페이지**: 헤더에 새 버튼이 생겼고, 프로젝트마다 카드가 있어 프로젝트 단위 설정을 보고 편집하며, 어떤 서비스가 덮어쓰는지와 병합 후 실제로 적용되는 내용을 확인할 수 있습니다. "제안 가져오기"는 보조 기능일 뿐이며 확인하기 전에는 저장되지 않습니다. ([`74151ac`](https://github.com/vantist/DevHub/commit/74151ac))

## 0.9.0 — 2026-11-30

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일과 상태 파일은 시작할 때 자동으로 변환됩니다(먼저 `.bak-<시각>`으로 백업하며, 선택 필드만 추가되고 데이터는 그대로입니다). 변환 후에는 더 오래된 devhub가 열 수 없습니다. 이미 열려 있는 에이전트 세션은 다시 열면 새 MCP 도구와 CLI 명령이 반영됩니다.

- **새 worktree 자동 초기화**: worktree에서 프로젝트의 서비스를 처음 시작할 때, 메인 체크아웃에서 git이 무시하는 설정 파일(예: `.env*`, `appsettings*.json`. 범위는 `worktreeInit.<프로젝트>.copy`와 프로젝트 루트의 `.worktreeinclude`가 정하며 기존 파일은 덮어쓰지 않습니다)을 복사하고 `node_modules`도 처리합니다. lockfile이 메인 체크아웃과 같으면 링크하고(Windows는 junction이라 개발자 모드가 필요 없습니다), 다르면 실제로 설치하며, 브랜치를 바꾸면 자동으로 전환됩니다. 폴더마다 `auto`, `install`(예: Next.js/Turbopack은 worktree 밖으로의 링크를 받아들이지 않습니다), `off`를 고를 수 있습니다. dotnet, uv, go는 명령 제안만 합니다. 설정이 없는 프로젝트의 동작은 이전과 완전히 같습니다. [worktree 초기화](docs/en/configuration.md#worktree-initialization)를 참고하세요. ([`5bc7a70`](https://github.com/vantist/DevHub/commit/5bc7a70))
- **`devhub worktree-init`과 관리 UI 패널**: CLI와 MCP `devhub_worktree_init`으로 모든 프로젝트의 제안을 한 번에 생성(경로만 나열하며 파일 내용은 읽지 않습니다)하고, 설정을 일괄 기록하며, 기존 worktree에 수동으로 다시 적용할 수 있습니다. 관리 UI의 "더보기 → worktree 초기화"는 모든 프로젝트의 제안을 한눈에 보여 주고 선택해서 함께 적용할 수 있으며, 이미 설정된 프로젝트는 덮어쓰지 않습니다. ([`0b796ee`](https://github.com/vantist/DevHub/commit/0b796ee))
- **웹사이트에 변경 기록 페이지 추가**: 홈페이지에 현재 버전 번호를 표시하고 중국어와 영어 변경 기록 페이지를 새로 만들었습니다. ([`2b3a88b`](https://github.com/vantist/DevHub/commit/2b3a88b))
- **HTTPS 프록시 권장 방식을 Let's Encrypt로 변경**: 문서에서 Let's Encrypt(DuckDNS/Cloudflare)를 권장 방식으로 하고, 로컬 자체 서명 CA는 대안으로 두었으며, 각 모드의 비교표를 추가했습니다. ([`0025930`](https://github.com/vantist/DevHub/commit/0025930))

## 0.8.0 — 2026-11-30

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 변환되지 않습니다. 이미 열려 있는 에이전트 세션은 다시 열면 새 MCP와 hook을 불러옵니다. 자동 등록을 쓰려면 Codex와 Antigravity는 다시 설치해야 합니다([에이전트용 가이드](docs/en/agents.md) 참고).

- **Codex와 Antigravity가 MCP 서버를 자동 등록**: plugin을 설치한 뒤 `codex mcp add`나 `agy mcp add`를 직접 실행할 필요가 없습니다. Codex는 약 0.147.0부터 지원하며, 그보다 오래된 버전은 skill만 설치되어 MCP는 직접 등록해야 합니다. 참고: Codex는 hook을 불러오지 않으므로 SessionStart 안내는 여전히 없습니다. 둘 다 MCP 서버를 plugin 폴더에서 시작하므로 `here`를 쓸 때는 `cwd` 매개변수를 넘기세요. ([`b9c70ab`](https://github.com/vantist/DevHub/commit/b9c70ab))
- **Antigravity에도 SessionStart 안내**: 동작은 Claude Code와 같고(autoStart 포함) Claude Code에는 영향이 없습니다. ([`b9c70ab`](https://github.com/vantist/DevHub/commit/b9c70ab))
- **`SECURITY.md` 추가**: GitHub를 통해 취약점을 비공개로 제보하는 방법을 설명하며, 최신 버전만 지원합니다. ([`b9c70ab`](https://github.com/vantist/DevHub/commit/b9c70ab))
- **수정: Windows에서 devhub 서버를 재시작하면 서비스를 이어받지 못하던 문제**: 재시작 후 해당 서비스가 "사용 중"으로 표시되었으나, 이제는 평소처럼 이어받고 pid도 그대로입니다. ([`a685f3b`](https://github.com/vantist/DevHub/commit/a685f3b))
- **수정: Windows에서 컨테이너의 상대 volume**: `./seed:/seed`의 컨테이너 쪽이 백슬래시로 바뀌던 문제를 고쳐, 이제 호스트 쪽만 변환합니다. ([`a5f911d`](https://github.com/vantist/DevHub/commit/a5f911d))
- **Windows를 필수 자동 테스트에 포함**: 테스트를 크로스 플랫폼으로 바꿔, 이후 버전은 Windows에서도 모든 테스트를 통과합니다. ([`379d892`](https://github.com/vantist/DevHub/commit/379d892))

## 0.7.0 — 2026-11-30

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일은 변환되지 않습니다. 이미 열려 있는 에이전트 세션은 다시 열면 새 MCP 매개변수가 반영됩니다. **배포 위치가 바뀌었습니다**: 0.7.0부터는 GitHub에서만 배포하며 이전 배포처는 더 이상 갱신되지 않으므로, **이미 설치한 사용자는 직접 이전해야 합니다**(아래 "배포를 GitHub로 이전" 참고).

- **배포를 GitHub로 이전**: 저장소를 <https://github.com/vantist/DevHub>로 옮겼고 이전 코드베이스는 더 이상 갱신되지 않습니다. 설치는 축약형을 사용합니다: `claude plugin marketplace add vantist/DevHub`, `codex plugin marketplace add vantist/DevHub`, `agy plugin install https://github.com/vantist/DevHub`. **이전 배포처에서 설치한 사용자**는 0.6.x의 버전 확인이 새 버전에 닿지 않아 알림이 오지 않으므로 아래 명령을 실행하세요: ([`66b44f6`](https://github.com/vantist/DevHub/commit/66b44f6))

```sh
# Claude Code（다시 열면 적용）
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

  설정 파일, 서비스, 감사 로그(`~/.config/devhub`)는 영향을 받지 않습니다. `autoUpdate`를 켜 두었다면 이전 후 `devhub plugin autoupdate on`을 한 번 더 실행하세요. `settings.json`에 남은 이전 배포처가 `vantist/DevHub`로 바뀝니다(다른 설정은 유지). 0.7.0부터 `devhub plugin check`와 SessionStart hook은 Claude Code에 등록된 marketplace 배포처가 `vantist/DevHub`가 아닐 때(로컬 폴더 제외) 이 이전 명령을 함께 보여 줍니다. 자세한 내용은 [에이전트용 가이드](docs/en/agents.md)의 "이전 배포처에서 이전하기"를 참고하세요.
- **버전 확인이 GitHub를 직접 읽도록 변경**: `devhub plugin check`, SessionStart hook, 관리 UI는 더 이상 git이 필요 없으며, GitHub에 연결할 수 없을 때만 git으로 되돌아갑니다. ([`66b44f6`](https://github.com/vantist/DevHub/commit/66b44f6))
- **claim 대기 가능: `--wait-claim <시간>`**: 다른 세션이 claim하고 있을 때, 상대가 release하거나 기한이 끝날 때까지 기다렸다가 이어서 진행할 수 있습니다(형식은 `--ttl`과 같고 최대 30분). 시간이 초과되면 이전처럼 종료 코드 5로 끝나며 기다린 시간과 보유자를 알려 줍니다. MCP 매개변수는 `waitClaim`(최대 5분)입니다. 지정하지 않으면 동작은 그대로입니다. ([`ae0d5fc`](https://github.com/vantist/DevHub/commit/ae0d5fc))
- **MIT 라이선스 채택**: `LICENSE`를 추가하고 `package.json`, plugin 정보, README, 홈페이지에 표시했습니다. ([`26e63cb`](https://github.com/vantist/DevHub/commit/26e63cb))
- **자동 테스트와 릴리스**: GitHub Actions가 macOS, Linux, Windows에서 테스트와 CodeQL 검사를 실행하고, `vX.Y.Z` 태그를 푸시하면 GitHub Release가 자동으로 만들어집니다. 홈페이지는 GitHub Pages로 배포하며 주소는 그대로 `devhub.vantist.dev`입니다. ([`66b44f6`](https://github.com/vantist/DevHub/commit/66b44f6))
- **예시와 문서를 중립적인 이름으로**: 예시, 테스트, 문서에서 `demoapi`, `web` 같은 이름을 쓰도록 하고, 특정 네트워크 환경 전용 설명은 삭제했습니다. ([`66b44f6`](https://github.com/vantist/DevHub/commit/66b44f6))

## 0.6.0 — 2026-11-30

**업그레이드 안내**: **devhub 서버를 재시작할 필요가 없으며** 설정 파일도 변환되지 않습니다. 이미 열려 있는 에이전트 세션은 다시 열면 새 MCP 도구가 반영됩니다. **동작이 더 엄격해짐**: 이전의 `devhub_restart`와 `devhub_start`가 `switch`로 worktree를 바꿀 때 이제 `confirm: true`가 필요하며, 없으면 오류를 반환합니다.

- **MCP를 CLI와 같은 기능으로 맞추고 범주별로 묶음**: 기존 9개 도구는 자주 쓰는 작업만 다뤘지만, 이제 13개의 그룹 도구(`devhub_ops`, `devhub_observe`, `devhub_service` 등. 하위 작업은 `action`으로 지정)가 CLI의 모든 기능을 다룹니다. 확인이 필요한 작업(서비스와 스택 삭제, `proxy renew`, `tls apply`, `machine stop`, `switch`, `server restart` 등)에는 `confirm: true`가 필수입니다. 일부러 제공하지 않는 것: 토큰 쓰기, `logs --follow`(`since` 폴링으로 대체), `service show --reveal`. 기존 9개 도구의 이름과 매개변수는 그대로 동작합니다. 문서와 skill은 MCP가 있는 클라이언트는 MCP를 우선 쓰고 CLI는 보조로 두며, 한 에이전트에서 둘을 섞어 쓰지 말라고 권장합니다. ([`90dc672`](https://github.com/vantist/DevHub/commit/90dc672))
- **수정: "테스트 알림 보내기"를 눌러도 반응도 안내도 없던 문제**: 누르는 시점에 권한을 다시 확인하고 결과를 패널 안에서 설명합니다(차단됨, 안전하지 않은 출처, 브라우저가 거부, 브라우저가 표시했다고 보고하지 않음). macOS 알림이 꺼져 있거나 집중 모드처럼 브라우저가 감지할 수 없는 경우에는 점검 목록도 보여 줍니다. ([`90dc672`](https://github.com/vantist/DevHub/commit/90dc672))

## 0.5.0 — 2026-11-28

**업그레이드 안내**: 업데이트 후 **devhub 서버를 재시작해야 합니다**(관리 중인 서비스는 영향을 받지 않습니다). 설정 파일과 상태 파일은 시작할 때 자동으로 변환됩니다(먼저 `<파일명>.bak-<시각>`으로 백업).

- **업데이트에 재시작이 필요 없고, 코어가 바뀔 때만 재시작**: 관리 UI는 설치된 최신 버전에서 바로 제공되므로 plugin 업데이트 후 페이지에 "UI가 업데이트되었습니다"가 표시되고 새로고침하면 적용됩니다. 재시작이 필요한 것은 코어가 바뀔 때뿐이며, 재시작해도 관리 중인 서비스는 멈추지 않습니다(pid 동일, 연결 유지). 업데이트 알림은 "재시작 불필요", "재시작 필요", "UI가 업데이트되었습니다"를 구분해 알려 줍니다. **이번 업데이트는 재시작이 필요합니다.** ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **설정 파일과 상태 파일에 포맷 버전을 도입하고 옛 형식은 자동 변환**: 옛 형식은 불러올 때 백업한 뒤 변환합니다. 실행 중인 버전보다 새로운 형식은 업그레이드를 안내하며 시작을 거부합니다. 업데이트 알림에는 "시작할 때 설정이 자동 변환됩니다"라고 표시됩니다. **이번 업데이트는 설정 파일과 상태 파일을 변환합니다**(백업 후). ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **관리 API 프로토콜 버전**: 새 CLI가 특정 API가 없는 옛 서버를 만나면 `devhub server restart` 실행을 안내합니다. 옛 CLI는 새 서버에서도 그대로 동작합니다. ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **홈페이지와 문서가 번체 중국어와 영어를 지원**: 영어 홈페이지 `/en/`, `README.en.md`, `docs/en/`을 추가했고 헤더에서 언어를 바꿀 수 있습니다. 번역 용어를 통일하는 [용어집](docs/en/glossary.md)도 생겼습니다. ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **관리 API 토큰(선택)**: `devhub server token on|off|regenerate|url`. 기본값은 꺼짐이며 이전과 똑같이 동작합니다. 켜면 CLI, MCP, plugin이 자동으로 토큰을 보내고 웹 페이지는 `?token=`으로 처음 한 번 로그인합니다. ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **프록시 도메인에서 관리 UI를 끌 수 있음**: `server.adminViaProxy`의 기본값은 `true`입니다. `false`로 설정하면(`devhub server proxy-admin off` 또는 설정 패널의 체크박스) 프록시 도메인의 `/devhub/`는 404를 반환하고 관리 UI는 `http://127.0.0.1:4999`에서만 쓸 수 있습니다. ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **env 값을 기본으로 마스킹**: 관리 UI와 `devhub service show`는 `env`, `environment`, `build.args`의 값을 `***`로 표시합니다. 실제 값은 `--reveal`을 붙이면 보입니다. 편집 폼은 실제 값을 자동으로 가져오며 `***`를 다시 저장하지 않습니다. ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **보안 검토에 따른 수정**: 관리 UI에 임베드와 교차 사이트 요청에 대한 보호를 추가하고, Windows 드라이브 경로를 막고, 설정 내보내기와 환경 스냅샷에서 URL 안의 자격 증명을 마스킹하고, 상태 파일과 로그 파일의 권한을 강화했습니다. 위협 모델은 [개발과 유지보수](docs/en/development.md#security-model)를 참고하세요. ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))

## 0.4.0 — 2026-11-28

이 버전은 0.3.3과 같은 날 릴리스되었습니다. MCP 서버, 서비스 의존성과 헬스 체크, 로컬 자체 서명 CA, 새 버전 알림, plugin 자동 업데이트는 0.3.3을 참고하세요.

- **리버스 프록시 고급 기능**: 서브도메인 라우팅, 접두사 재작성, 요청과 응답 헤더 조작, Host와 `X-Forwarded-*` 옵션, 업스트림 타임아웃, 브라우저 측 HTTP/2, 백엔드가 시작되지 않았을 때의 안내 페이지. 모두 관리 UI에서 편집할 수 있습니다. ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))
- **컨테이너를 Containerfile/Dockerfile로 빌드 가능**: 새 `build` 필드, 컨텍스트 내용이 바뀐 경우에만 다시 빌드, 빌드 출력을 로그 패널에 표시, 타임아웃과 취소를 지원합니다. ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))
- **컨테이너에도 준비 확인을 설정하고 환경을 확인 가능**: 컨테이너는 `healthcheck`를 설정할 수 있습니다. 프로세스 서비스는 `envFile`과 `requires`(`.nvmrc`, `global.json`, `.tool-versions`, `mise.toml`을 읽으며 경고만 합니다)를 설정할 수 있습니다. `devhub env`, UI의 환경 스냅샷, MCP `devhub_env`로 환경을 확인할 수 있습니다(민감한 값은 마스킹). ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))
- **서비스 편집 폼을 더 간결하게**: 기본으로 필수 필드만 보여 주고, 선택 필드는 주제별로 펼칠 수 있는 영역에 묶고, 제목 옆에 설정된 개수를 표시하며, 값이 있으면 자동으로 펼칩니다. 저장되는 내용은 바뀌지 않습니다. ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))
- **수정: worktree를 바꾼 뒤 "모두 재시작"의 충돌 처리**: 스택 카드에서 새 worktree를 고른 뒤, 구성원이 다른 스택에서 사용 중인 상태로 "모두 재시작" 또는 "나머지 시작"을 누르면 충돌 패널의 기본값이 "새 worktree로 전환하고 재시작"이 되고, "현재 worktree 유지"는 보조 선택지가 됩니다. 프로젝트 행의 충돌 패널도 같습니다. ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))
- **응답 헤더 필드 통합**: 이전의 `rewriteHeaders`를 `responseHeaders`(문자열, `null`, `[{from,to}]`)로 합쳤습니다. 옛 설정 파일은 고치지 않아도 동작하며, UI에서 저장하면 새 필드만 남습니다. ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))

## 0.3.3 — 2026-11-28

- **MCP 서버, plugin 자동 업데이트, 새 버전 확인**: `devhub mcp`로 에이전트가 서비스를 직접 조회하고 조작할 수 있습니다. `devhub plugin autoupdate`, `check`, `/devhub:update`로 plugin 업데이트를 관리하고, SessionStart hook과 관리 UI 헤더가 새 버전을 알려 줍니다(`DEVHUB_NO_UPDATE_CHECK=1`로 끌 수 있음). ([`3edd410`](https://github.com/vantist/DevHub/commit/3edd410))
- **서비스 의존성과 헬스 체크**: 새 `dependsOn`(`service_started`, `service_healthy`)과 `healthcheck`(http, tcp, exec). 스택은 의존 순서대로 시작합니다. ([`3edd410`](https://github.com/vantist/DevHub/commit/3edd410))
- **로컬 자체 서명 CA**: `tls.mode`에 `local-ca`(devhub 자체 CA, 도메인과 토큰이 필요 없음)와 `custom`(직접 준비한 인증서)을 추가해 Let's Encrypt와 함께 세 가지 중 고를 수 있습니다. ([`3edd410`](https://github.com/vantist/DevHub/commit/3edd410))

## 0.3.2 — 2026-11-26

이 버전은 번호가 붙은 첫 버전이며, 버전 표기를 시작하기 전에 만든 모든 기능을 포함합니다.

- **로컬 개발 서버 런처**: 서비스 매트릭스, 스택 시작·중지, 여러 worktree 전환, 관리 UI, 로그 뷰어. ([`34a167e`](https://github.com/vantist/DevHub/commit/34a167e))
- **내장 HTTPS 리버스 프록시**: Let's Encrypt(Cloudflare와 DuckDNS의 DNS-01)와 함께 쓰며 Caddy를 대체합니다. ([`34a167e`](https://github.com/vantist/DevHub/commit/34a167e))
- **Podman/Docker 컨테이너 서비스**: 프로세스 서비스와 시작·중지, 상태, 스택 흐름을 공유합니다. ([`f283336`](https://github.com/vantist/DevHub/commit/f283336))
- **`devhub` CLI와 skill**: 에이전트가 서비스를 재시작하고 관리할 수 있습니다. 행위자 표시, 감사 로그, claim 기능을 추가했습니다. ([`ff9353d`](https://github.com/vantist/DevHub/commit/ff9353d))
- **에이전트 plugin**: Claude Code, Codex, Antigravity에 skill, CLI, 명령을 설치할 수 있습니다. plugin 폴더에서 서버를 시작·중지·재시작하는 `devhub server` 명령을 추가했습니다. ([`40d0bff`](https://github.com/vantist/DevHub/commit/40d0bff))
- **Windows 네이티브 지원**: 운영체제 차이를 한곳에서 처리하고 Windows 인수 점검표를 제공합니다. ([`a8ea282`](https://github.com/vantist/DevHub/commit/a8ea282))
- **공용 디자인 시스템과 홈페이지**: 관리 UI와 홈페이지가 같은 디자인을 씁니다. ([`a8ea282`](https://github.com/vantist/DevHub/commit/a8ea282))
