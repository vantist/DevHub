# 변경 기록

원본은 번체 중국어판([`CHANGELOG.md`](CHANGELOG.md))이며, 이 파일은 그 한국어 번역입니다.

## 0.15.1

**업그레이드 안내**: 0.15.0에서 업데이트하면 **devhub 서버를 다시 시작해야 합니다**(코어 변경, `coreVersion` 15. 관리 중인 서비스는 영향을 받지 않으며 pid도 바뀌지 않습니다). **설정 파일과 상태 파일은 변환되지 않으며**, 이미 열려 있는 에이전트 세션에도 영향이 없습니다.

- **Windows에서 외부 명령의 오류 메시지가 깨지는 문제 수정**: Orca가 설치되지 않았을 때 헤더 안내가 `'orca' ��…`로 표시되었습니다. 번체 중국어 Windows의 cmd는 CP950(Big5)으로 오류를 출력하는데 UTF-8로 해석했기 때문입니다. 외부 명령(orca, git, podman, docker, glab 등)의 출력은 바이트 단위로 받아 줄마다 해석합니다. 올바른 UTF-8은 그대로 두고, 그 밖의 줄은 `chcp`로 확인한 시스템 코드 페이지(CP950／936／932／949 등)로 해석합니다. 서비스 로그와 컨테이너 로그 스트림도 같습니다(한 로그에 두 인코딩이 섞여 있어도 처리). macOS와 Linux는 영향이 없습니다.
- **명령이 없으면 devhub의 다국어 안내를 표시**: 명령을 찾을 수 없을 때(`ENOENT` 또는 cmd.exe를 거친 exit 9009) 헤더에 시스템 원문 메시지 대신 "orca 명령을 찾을 수 없습니다. 설치되어 있고 PATH에 있는지 확인하거나 환경 변수 `ORCA_CLI_COMMAND`를 설정하세요"(4개 언어)를 표시합니다. 상태에 `orcaMissing` 필드가 추가되었습니다.
- **선택할 worktree가 없으면 빈 드롭다운을 표시하지 않음**: worktree 소스가 없거나 해당 프로젝트에 worktree가 없으면 서비스 행, 프로젝트 행("혼합" 포함), 스택 편집기에 "—"를 표시합니다. worktree가 있을 때의 동작은 그대로입니다.
- Windows 문자 인코딩 해석 테스트를 추가했습니다(Big5／Shift_JIS 바이트로 모의).
## 0.15.0

**업그레이드 안내**: 0.14.0에서 업데이트하면 **devhub 서버를 다시 시작해야 합니다**(코어 변경, `coreVersion` 14. 관리 중인 서비스는 영향을 받지 않으며 pid도 바뀌지 않습니다). **설정 파일과 상태 파일은 변환되지 않으며**, 이미 열려 있는 에이전트 세션에도 영향이 없습니다.

- **수정: 설정 패널에서 DNS 토큰을 입력하고 「적용」을 누르면 입력란이 비워지는데 라벨은 계속 「설정 안 됨」**: env 파일 경로 입력란이 빈 문자열이면 서버가 「경로는 비워 둘 수 없습니다」라며 적용 전체를 거부해 토큰이 기록되지 않았고, 화면을 다시 그리면서 토큰 입력란까지 지워졌습니다. 이제 경로 입력란을 비우면 기본 경로를 사용하며(기본값은 입력란 아래에 표시), 기록한 뒤 다시 읽어 확인하고, 실패(쓸 수 없는 경로, 권한, 다시 읽을 수 없음)는 파일 경로가 포함된 오류로 알려 조용히 실패하지 않습니다. 실패하면 입력한 토큰을 남겨 다시 시도하기 쉽게 하고, 성공하면 입력란을 비우고(표시하지 않음) 라벨을 「설정됨」으로 바꾸며 「토큰을 저장했습니다」를 표시하고 패널은 열어 둡니다.
- **env 파일 경로를 선택할 수 있습니다**: 입력란 옆에 「선택…」 추가. devhub를 실행 중인 컴퓨터에서 기본 파일 선택 창(macOS, Windows, Linux는 `zenity`／`kdialog`)을 열어 경로만 돌려주며 파일 내용은 읽지 않습니다. 데스크톱이나 프로그램이 없으면 안내하고 직접 입력으로 돌아갑니다. 새 API `POST /api/tls/pick-file`.
- **저장된 위치를 파일 관리자에서 보기**: 토큰 라벨과 인증서 디렉터리의 경로가 링크가 되어, 누르면 Finder／탐색기에서 해당 파일을 보여 줍니다. 열 수 있는 것은 설정의 env 파일과 인증서 디렉터리뿐이며 임의의 경로는 받지 않습니다. 새 API `POST /api/tls/reveal`. 두 API 모두 UI 전용입니다(`docs/cli-parity.md`에서 제외로 표시).
- **인증서 디렉터리 표시가 실제와 일치**: 패널에 실제로 쓰는 절대 경로를 표시합니다. 새로 만드는 Windows 설정 파일은 `~/.config/devhub/certs`를 고정해 두지 않으며, 기본값은 토큰 파일과 같은 `%APPDATA%\devhub`입니다. **기존 설정은 바꾸지 않습니다**(이미 `~/.config/devhub/certs`가 있는 Windows 사용자의 인증서 위치는 그대로).
- **DuckDNS 전용 항목 표시**: 「신청 전에 A 레코드를 127.0.0.1로 설정」과 「TXT 리졸버」에 「DuckDNS 전용」이라고 표시합니다.
- UI 문구는 4개 언어. README 외의 문서(`docs/https-proxy.md`, `docs/cli-parity.md`, 중·영)와 설정 패널 스크린샷(번체 중국어·영어 두 세트)도 함께 갱신했습니다.

## 0.14.0

**업그레이드 안내**: 0.13.1에서 업데이트하려면 **devhub 서버를 재시작해야 합니다**(코어 변경, `coreVersion` 13이며 관리 중인 서비스는 영향을 받지 않고 pid도 그대로입니다). **설정 파일과 상태 파일은 변환되지 않으며** 이미 열려 있는 에이전트 세션에도 영향이 없습니다.

- **관리 UI가 번체 중국어, 영어, 일본어, 한국어를 지원**: 헤더의 언어 메뉴(각 언어는 자기 이름으로 표시)에서 새로 고침 없이 즉시 전환되며 `<html lang>`도 설정됩니다. 기본값은 브라우저 언어(`navigator.languages`. 모든 중국어는 번체 중국어로 대응하고, 인식하지 못하는 언어는 영어로 대체)를 따르며, 선택한 언어는 브라우저의 `localStorage`(`devhub.lang`)에 저장됩니다. UI의 모든 문구(버튼, `title`/`aria-label`/`placeholder`, 확인 대화상자, 토스트, 빈 상태, 브라우저 알림, 상대 시간, 복수형과 날짜 형식)는 `ui/i18n/{zh-TW,en,ja,ko}.mjs`로 옮겼으며 용어집은 `ui/i18n/GLOSSARY.md`입니다. 서버가 UI에 돌려주는 오류 메시지는 여전히 번체 중국어입니다(CLI, MCP, API 출력은 그대로). 흔한 오류(서비스/프로젝트/worktree를 찾을 수 없음, 이미 실행 중, 포트가 사용 중 등)에는 안정적인 `code`와 `params`도 함께 담기며 UI가 이를 번역하고, `code`가 없는 메시지는 그대로 표시됩니다. 설정 파일과 상태 파일은 그대로입니다. 새 `test/i18n-ui.test.mjs`: 네 로케일의 키와 매개변수가 같아야 하며, UI 코드를 스캔해 하드코딩된 중국어가 남지 않도록 합니다.

## 0.13.1

**업그레이드 안내**: 에이전트가 읽는 문구만 바뀌었으므로 **devhub 서버를 재시작할 필요가 없습니다**(코어는 그대로이고 `coreVersion`은 12 그대로입니다). 이미 열려 있는 에이전트 세션은 다시 열면 새 skill, MCP 문구, 힌트가 적용됩니다.

- **에이전트용 문구를 영어로 다시 작성**: `skills/devhub/SKILL.md`, MCP 도구와 매개변수 설명, `/devhub:*` 명령, SessionStart 힌트, 플러그인 매니페스트 설명을 영어로 바꿨습니다(에이전트는 영어 지시를 더 안정적으로 따릅니다). 사람이 읽는 CLI 메시지와 사용자 문서(README, `docs/`)는 그대로입니다.
- **skill에 점진적 공개 적용**: `SKILL.md` 본문이 128줄에서 94줄로 줄었고, 언제 쓰는지, 재시작·테스트·해제 흐름(완료 기준 포함), 종료 코드와 대처, 사용자 동의가 필요한 작업, 절대 하지 말아야 할 일만 남겼습니다. 전체 명령표, 서비스와 스택 설정, worktree 초기화, 프록시와 인증서(DNS 토큰 전달 포함), devhub 서버, MCP 대응표, 문제 해결은 `skills/devhub/references/`로 옮기고, 각각 언제 읽어야 하는지를 한 줄로 안내합니다.
- **사용자에게 묻는 일을 줄임**: 확인이 필요한 것은 "동의 필요" 표에 있는 작업뿐이고, 그 밖의 작업(`restart --here`, `claim`, `release`, 로그와 `env` 읽기 포함)은 에이전트가 알아서 처리합니다. CLI와 MCP 사용 규칙(MCP가 있으면 MCP를 쓰고 섞어 쓰지 않음)을 본문 맨 앞으로 옮겼습니다.
- MCP 도구 설명을 간결하게 줄였습니다. 도구마다 요약 한 줄과 액션 목록만 두고, 공통 규칙(`confirm`, `here`/`cwd`)은 매개변수 설명에만 적었으며, 매개변수 설명은 한 문장으로 줄였습니다. 동작, 매개변수, 종료 코드는 그대로입니다.

## 0.13.0

**업그레이드 안내**: 0.12.1에서 업데이트하려면 **devhub 서버를 재시작해야 합니다**(코어 변경, `coreVersion` 12이며 관리 중인 서비스는 영향을 받지 않고 pid도 그대로입니다). **설정 파일과 상태 파일은 변환되지 않으며**, 새 필드가 없는 예전 설정 파일도 그대로 동작합니다.

- **스택과 프로젝트의 "전체 시작/재시작/중지"를 `dependsOn` 그래프에 따라 병렬로 실행**: 의존성이 없거나 의존 대상이 이미 조건(`service_started`/`service_healthy`)을 충족한 멤버는 함께 시작하고, 각자 자기 포트를 기다리며 관련 없는 멤버를 기다리지 않습니다. 중지와 재시작의 중지 단계는 의존의 역순(하위부터)으로 병렬 실행하고, 재시작의 시작 단계도 그래프를 따릅니다. **동작 변경**: 서로 `dependsOn`이 없는 멤버는 독립적인 것으로 보고 함께 시작하며, 더 이상 멤버 순서대로 하나씩 시작하지 않습니다. 순서가 중요한 곳에는 `dependsOn`을 쓰거나 `stackConcurrency`를 `1`로 설정해 하나씩 시작하는 방식으로 되돌리세요.
- **실패는 하위 멤버만 막음**: 멤버가 시작에 실패하면 그것에 (직접 또는 간접으로) 의존하는 멤버는 시작하지 않고 해당 작업 단계가 사유와 함께 `blocked`로 표시되며, 관련 없는 멤버는 정상적으로 끝납니다. 전체 결과는 실패이고 `job.error`와 CLI, MCP 출력에 실패한 서비스와 막힌 서비스가 나열됩니다. CLI와 MCP의 종료 코드와 출력 형식은 그대로입니다(단계는 의존 순서로 나열되고 새 `blocked` 상태가 추가됨). 감사 기록은 모든 작업이 끝날 때 한 번만 기록됩니다. 재시작에서는 중지에 실패한 멤버와 그에 연결된 멤버는 시작하지 않고 나머지는 정상적으로 재시작하며, 중지할 때는 하나가 실패해도 나머지를 중단하지 않습니다.
- **새 설정 `stackConcurrency`**: 동시에 실행할 서비스 수의 상한으로 기본값은 4입니다(미설정 또는 `0`이면 기본값). 큰 스택이 컴퓨터에 과부하를 주지 않게 하기 위한 것이며, `1`이면 예전처럼 하나씩 실행합니다. [configuration.md](docs/en/configuration.md#format)와 [usage.md](docs/en/usage.md#stacks)를 참고하세요.

## 0.12.1

**업그레이드 안내**: 0.12.1에서 업데이트하려면 **devhub 서버를 재시작해야 합니다**(코어 변경, `coreVersion` 11이며 관리 중인 서비스는 영향을 받지 않고 pid도 그대로입니다). **설정 파일과 상태 파일은 변환되지 않으며** API는 하위 호환을 유지합니다(새 필드와 선택적인 `lang` 쿼리 매개변수만 추가됨). 이미 열려 있는 에이전트 세션은 재시작 후에 새 MCP와 CLI 설명이 적용됩니다.

- **헤더에 항상 보이는 버전 태그**: 실행 중인 버전(예: `v0.12.1`)이 devhub 제목 옆에 항상 표시되므로, "새 버전"이나 "서버 재시작" 알약이 나타나기를 기다리지 않아도 됩니다. 팝오버에는 실행 중인 버전, 설치된 버전(실행 중인 버전과 다르면 devhub 서버 재시작이 필요하다고 표시), 코어 버전, 해당 버전의 GitHub Release 페이지와 변경 기록 링크가 표시됩니다. 버전 확인을 끈 경우(`DEVHUB_NO_UPDATE_CHECK=1`)에도 태그는 표시되며, `GET /api/update`의 비활성 응답에 `local`(실행 중인 버전)과 `core`(코어 버전)가 추가됩니다.
- **새 버전 알림에 변경 내용 표시**: "새 버전"과 "서버 재시작" 알약의 팝오버에 "새로운 내용" 섹션이 추가되어, 실행 중인 버전부터 새 버전까지의 모든 버전이 한 줄씩(가장 최신은 펼쳐진 상태로) 나열됩니다. 버전, "재시작" 표시(해당 버전의 업그레이드 안내가 재시작을 요구하는 경우), 각 변경의 제목이 표시되고 "전체 내용"으로 펼칠 수 있습니다. 긴 내용은 블록 안에서 스크롤되며 웹사이트의 "전체 변경 기록" 링크도 있습니다. 설치된 업데이트는 설치된 버전 디렉터리에서 `CHANGELOG.md`/`CHANGELOG.en.md`를 읽습니다. 원격 버전만 알고 설치된 것이 없으면 서버의 백그라운드 버전 확인이 원격 CHANGELOG(GitHub raw, 실패하면 git)도 가져와 `update-check.json`에 캐시하며, 브라우저가 외부에 연결하는 일은 없습니다. 변경 기록을 가져오지 못해도 이 섹션만 숨겨질 뿐 버전 확인이나 다른 기능에는 영향이 없습니다. 언어는 UI 언어를 따릅니다(현재는 번체 중국어).
- **CLI와 MCP에서도 변경 내용 표시**: `devhub plugin check`(MCP `devhub_plugin check`)는 새 버전이 있을 때 각 버전의 제목과 전체 변경 기록 링크를 나열합니다. `--lang en`(MCP `lang`)으로 영어를 선택할 수 있고, `--json`의 `changes`는 버전별 `{version, body, titles, restart}`(최신순)입니다. 관리 API `GET /api/update`와 `POST /api/update/check`는 `changes`를 반환하고 `?lang=en`을 받습니다.
- **대화상자 제목과 버튼 줄 고정**: 서비스 편집기, 스택 편집기, worktree 초기화, 설정 등 모든 대화상자에서 제목과 아래쪽 버튼(예: "제안 모두 채우기", "변경 N건 저장", "닫기")이 긴 내용에서도 스크롤되어 사라지지 않습니다. 스크롤되는 것은 가운데 영역뿐입니다. 높이는 뷰포트(모바일 브라우저 막대 포함)에 맞고, 버튼 줄은 좁은 폭에서 줄바꿈됩니다.

## 0.12.0

**업그레이드 안내**: 0.11.2에서 업데이트하려면 **devhub 서버를 재시작해야 합니다**(코어 변경, `coreVersion` 10이며 관리 중인 서비스는 영향을 받지 않고 pid도 그대로입니다). **설정 파일과 상태 파일은 변환되지 않으며** 이미 열려 있는 에이전트 세션에도 영향이 없습니다.

- **관리 UI에서 devhub 서버를 재시작할 수 있음**: 헤더의 "서버 재시작" 알약 팝오버에 "지금 devhub 서버 재시작" 버튼이 추가되었습니다(재시작이 필요할 때만 표시). 누르면 먼저 페이지 안에서 확인을 요청하고(재시작되는 것은 devhub 서버뿐이며, 관리 중인 서비스는 영향을 받지 않고, 프록시와 UI는 몇 초 동안 중단됨), 확인하면 새 관리 API `POST /api/server/restart`를 호출합니다(다른 관리 API와 같은 로컬 출처 및 토큰 검사로 보호됨). 서버는 독립적인 프로세스를 띄워 `devhub server restart`와 같은 절차를 실행하고 설치된 최신 버전으로 전환합니다(Windows에서는 이 프로세스를 WMI로 만들어 에이전트의 Job Object 밖에 둠). 페이지는 "재시작 중"을 표시하며 폴링하다가 새 서버가 준비되면 스스로 다시 불러옵니다. 시간 초과(90초) 시에는 `devhub server status`를 실행하고 `server.log`(macOS/Linux는 `~/.config/devhub/server.log`, Windows는 `%APPDATA%\devhub\server.log`)를 확인하라고 안내합니다. `devhub server` 명령으로 시작하지 않은 인스턴스(`server.json` 없음)는 409를 받으므로, 직접 중지한 뒤 `devhub server start`를 실행하세요. CLI와 MCP에는 이미 `server restart`가 있었습니다. [CLI와 UI 대응](docs/en/cli-parity.md)을 참고하세요.

## 0.11.2

**업그레이드 안내**: 문구와 플러그인 설명만 바뀌었으므로 **devhub 서버를 재시작할 필요가 없습니다**.

- **포지셔닝 변경**: 홈페이지(각 언어), README, 플러그인 설명에서 devhub를 "AI 에이전트가 이끄는 개발을 위한 로컬 개발 도구"로 설명하도록 바꾸고, 기존 기능을 에이전트의 관점에서 다시 묶었습니다(MCP, CLI, skill을 통한 시작과 재시작, worktree 전환, 예약과 감사). 가이드 페이지에는 정기 재시작과 초기화 후 명령에 대한 요청 문장 예시가 추가되었습니다. 기능 변경은 없습니다.

## 0.11.1

**업그레이드 안내**: 0.11.0에서 업데이트하려면 **devhub 서버를 재시작해야 하며**(코어 변경, `coreVersion` 9이며 관리 중인 서비스는 영향을 받지 않고 pid도 그대로입니다) **설정 파일과 상태 파일은 변환되지 않습니다**. UI의 새 레이블은 페이지를 새로 고치면 보이고, 이미 열려 있는 에이전트 세션은 다시 열면 새 MCP와 CLI 문구가 적용됩니다.

- **DNS 공급자 토큰은 항상 사용자가 UI에서 입력하며 에이전트는 다루지 않는다는 점을 양쪽에서 분명히 안내**: 설정 패널의 Cloudflare와 DuckDNS 토큰 입력란에 "여기에만 입력하세요. 에이전트는 다루지 않으며 다뤄서도 안 됩니다. 채팅에 붙여 넣지 마세요"라는 레이블이 붙었습니다. MCP `devhub_tls` 설명, `skills/devhub/SKILL.md`, [에이전트용](docs/en/agents.md#dns-provider-tokens-for-agents)(각 언어), 시작하기 페이지에, 토큰이 필요하면 사용자가 `https://<프록시 호스트>/devhub/`(프록시가 없으면 `http://127.0.0.1:4999`) → 오른쪽 위 "설정" → 인증서: Let's Encrypt → DNS 공급자 → 토큰 입력란에 직접 입력해야 하며, 대화에 토큰을 붙여 넣으라고 요청해서는 안 된다고 명시했습니다.
- **토큰이 없거나 틀렸을 때 메시지에 입력 위치 표시**: `CLOUDFLARE_API_TOKEN`／`DUCKDNS_TOKEN`을 찾을 수 없거나, Cloudflare가 401／403을 반환하거나, DuckDNS가 요청을 거부하면 인증서 발급, `tls test`, `proxy status`의 오류에 같은 안내(UI URL 포함)가 붙어 에이전트가 그대로 전달할 수 있습니다. `devhub tls show`(MCP `devhub_tls show`, `GET /api/tls`의 `tokenGuide`)는 토큰이 설정되지 않은 동안 이를 추가합니다. 메시지에 토큰 자체가 포함되는 일은 여전히 없습니다.
- **두 종류의 토큰을 구분**: CLI의 `--token-stdin`／`--token-file`／`--clear-token`은 그대로 유지되며(하위 호환), 문서와 `devhub tls --help`에 이것들은 사용자가 자기 터미널에서 실행하는 대안이며 에이전트가 대신 실행하거나 요구하지 않는다고 명시했습니다. 관리 API 토큰(`devhub server token`)은 별개이고 CLI 전용이며 DNS 토큰과 함께 설명하지 않습니다.
- `docs/tls-panel.png`를 갱신했습니다. "TLS 설정은 CLI에 노출되지 않는다"고 잘못 적혀 있던 [HTTPS 리버스 프록시](docs/en/https-proxy.md#settings-panel)를 바로잡았습니다.

## 0.11.0

**업그레이드 안내**: 0.10.0에서 업데이트하려면 **devhub 서버를 재시작해야 합니다**(코어 변경, `coreVersion` 8이며 관리 중인 서비스는 영향을 받지 않고 pid도 그대로입니다). 설정 파일의 `schemaVersion`이 5가 되며 **시작할 때 자동으로 변환됩니다**(먼저 `.bak-<시각>`으로 백업되고, 선택적인 필드만 추가될 뿐 데이터는 바뀌지 않습니다). 변환 후에는 예전 버전의 devhub가 이 파일을 열지 못합니다. 이미 열려 있는 에이전트 세션은 새 MCP와 CLI 도움말을 보려면 재시작해야 합니다.

- **worktree 초기화에서 복사와 의존성 설치 뒤에 명령을 실행할 수 있음(`run`)**: 프로젝트 수준(`worktreeInit.<project>.run`, worktree 루트에서 실행)과 서비스 수준(`services.<key>.worktreeInit.run`, 서비스 `cwd`에서 실행)에서 선택적인 명령 목록을 지정할 수 있습니다. 복사로는 처리할 수 없는 로컬 전용 준비에 쓰는 것으로, 예를 들어 git이 추적하지만 메인 체크아웃에서는 수정되어 `git update-index --skip-worktree`로 숨겨 둔 파일이 있는 경우입니다(새 worktree는 git 버전을 받기 때문에 프런트엔드가 빈 페이지를 그립니다). 병합은 `copy`와 같아서 프로젝트 수준이 먼저, 그다음 서비스 수준(서비스는 키 순서)입니다. 한 worktree에 대해 모두 성공했을 때만 기록되며 한 번만 실행됩니다. `worktree-init apply --force`로 다시 실행할 수 있고, 메인 체크아웃에서는 실행되지 않습니다. 명령은 prestart와 같은 셸(Windows에서는 `cmd.exe`)로 실행되고 환경 변수 `DEVHUB_MAIN_CHECKOUT`, `DEVHUB_WORKTREE`, `DEVHUB_REPO`가 전달되며, 서비스 수준에서는 `DEVHUB_SERVICE`와 `DEVHUB_SERVICE_CWD`도 전달됩니다. 0이 아닌 코드로 끝난(또는 10분을 넘긴) 명령이 있으면 나머지는 실행되지 않고 서비스도 시작되지 않으며, 메시지와 출력은 서비스 로그와 감사 로그에 기록되고 다음 시작 때 재시도합니다. prestart와의 차이: `run`은 worktree마다 한 번이고, prestart는 `when` 규칙에 따라 시작할 때마다 실행됩니다. 예: `devhub service update web --set 'worktreeInit={"run":["cp \"$DEVHUB_MAIN_CHECKOUT/src/frontend/next.config.ts\" next.config.ts","git update-index --skip-worktree next.config.ts"]}'`. UI에서는 worktree 초기화 페이지(프로젝트 수준)와 서비스 편집기의 worktree 초기화 섹션(서비스 수준) 모두에 run 입력란이 있고 병합된 명령이 표시됩니다. CLI의 `worktree-init show`/`apply`는 run 결과를 보여 주고, `GET /api/worktree-init`의 `effective`에 `runs`가, 각 worktree의 `init`에 `runAt`이 추가됩니다. [worktree 초기화](docs/en/configuration.md#worktree-initialization)를 참고하세요.

## 0.10.0

**업그레이드 안내**: 0.9.3에서 업데이트하려면 **devhub 서버를 재시작해야 합니다**(코어 변경, `coreVersion` 7이며 관리 중인 서비스는 영향을 받지 않고 pid도 그대로입니다). 설정의 `schemaVersion`이 4가 되며 **시작할 때 자동으로 변환됩니다**(먼저 `.bak-<시각>`으로 백업되고, 선택적인 필드만 추가될 뿐 데이터는 바뀌지 않습니다). 변환 후에는 예전 버전의 devhub가 이 파일을 열지 못합니다. 이미 열려 있는 에이전트 세션은 다시 연 뒤에 새 MCP와 CLI 매개변수가 적용됩니다.

- **서비스 정기 재시작**: 서비스에 선택적인 `restartAt` 필드(`["04:00", "13:30"]` 같은 HH:MM 시각 목록, 서버 로컬 시간, 매일 반복)가 추가되었습니다. 예를 들어 라이선스가 매일 만료되는 개발 서버에 유용합니다. 실행 중인 서비스만 재시작되며(중지된 서비스는 시작하지 않음) 수동 재시작과 같은 절차(prestart 규칙, `dependsOn`, 컨테이너 사전 빌드, 바쁨 잠금)로 처리합니다. 에이전트가 예약한 서비스는 건너뛰고 기록하며 나중에 보충하지 않습니다. devhub가 실행되지 않았거나 컴퓨터가 잠든 사이에 지나간 시각은 보충하지 않습니다(2분 지연까지는 허용). 자동 재시작과 건너뛰기는 모두 활동 로그(행위자는 "System", 액션은 `schedule.restart`／`schedule.skip`)와 프로세스 서비스 로그에 기록됩니다. 서비스 행에는 "다음 재시작"이 표시되고 `/api/state`와 `devhub status`에는 `nextRestartAt`이 포함됩니다. 규칙은 [정기 재시작](docs/en/configuration.md#scheduled-restart)에 있습니다.
- **UI, CLI, MCP에서 설정 가능**: 서비스 편집기에 새 "정기 재시작" 섹션이 생겼습니다. `devhub service restart-at <service> [list|add|remove|set|clear] [HH:MM ...]`와 MCP `devhub_service` `restart-at`(`op`, `times`)은 여러 시각을 한 번에 추가하거나 제거할 수 있고, 즉시 적용되며 이 필드만 바꿉니다. 관리 API는 `PUT /api/services/:key/restart-at`입니다. `skills/devhub/SKILL.md`와 [에이전트용](docs/en/agents.md#scheduled-restart-for-agents)에 에이전트 사용 예시가 있습니다.

## 0.9.3

**업그레이드 안내**: 관리 UI만 바뀌었으므로 **devhub 서버를 재시작할 필요가 없고**, 페이지를 새로 고치기만 하면 됩니다.

- **서비스 표의 행 강조**: 그룹 행, 그룹 안의 서비스, 단독 서비스 행에 마우스를 올리면 그 행이 살짝 물들어 현재 위치를 알 수 있습니다. 행 안의 버튼에 키보드 포커스가 있을 때도 같은 단서가 나타납니다. 터치 기기에서는 강조가 계속 남아 있지 않습니다.

## 0.9.2

**업그레이드 안내**: 0.9.1에서 업데이트하려면 **devhub 서버를 재시작해야 합니다**(코어 변경, `coreVersion` 6이며 관리 중인 서비스는 영향을 받지 않고 pid도 그대로입니다). **설정 파일과 상태 파일은 변환되지 않습니다**. 이미 저장된 프로젝트 수준 설정은 그대로 동작합니다.

- **worktree 초기화의 "제안 채우기"가 서비스 수준을 우선**: 한 서비스의 `cwd`에 속한 설정 파일(예: `src/backend/Demo.Api/appsettings.Development.json`)과 의존성 디렉터리는 이제 `/src/backend/...` 경로로 프로젝트 수준에 채워지는 대신 해당 서비스의 서비스 수준에 제안됩니다(패턴은 서비스 `cwd` 기준의 상대 경로로, 예를 들어 `appsettings.Development.json`이고 `deps`는 `auto`). 프로젝트 수준에는 여러 서비스가 공유하거나 서비스 `cwd` 밖에 있는 것(다른 곳을 가리키는 `envFile`)만 들어갑니다. 설정 페이지에서 "제안 채우기"는 먼저 서비스 수준 제안을 서비스 행에 놓고("대기 중"으로 표시) "저장"을 누르면 프로젝트 수준과 함께 기록합니다. 그다음 서비스 행에는 서비스 수준이 설정된 것으로 표시됩니다. 프로젝트 수준 의존성 디렉터리도 마찬가지로 여러 서비스가 공유하는 것만 담습니다. 한 서비스의 의존성(그 `cwd` 또는 그 위의 가장 가까운 lockfile/프로젝트 파일 디렉터리)은 서비스 수준의 `deps: auto`가 됩니다.
- API/CLI/MCP: `suggest <project>`/`--all`의 `suggest`에 `serviceProposals`(서비스 키 → `{ copy, deps }`, `service update`로 기록, 텍스트 출력에는 명령이 나열됨)가 추가되었습니다. `proposal`, `copy`, `deps`는 이제 프로젝트 수준 항목만 담습니다(서비스가 하나뿐인 프로젝트에서는 보통 비어 있음). `PUT /api/worktree-init`은 선택적인 `services`(서비스 키 → 서비스 수준 설정 또는 `null`)를 받으며, 프로젝트 수준과 같은 호출로 기록됩니다.

## 0.9.1

**업그레이드 안내**: 0.9.0에서 업데이트하려면 **devhub 서버를 재시작해야 합니다**(코어 변경, `coreVersion` 5이며 관리 중인 서비스는 영향을 받지 않고 pid도 그대로입니다). 설정 파일의 `schemaVersion`이 3이 되며 **시작할 때 자동으로 변환됩니다**(먼저 `.bak-<시각>`으로 백업되고, 선택적인 필드만 추가될 뿐 데이터는 바뀌지 않습니다). 변환 후에는 예전 버전의 devhub가 이 파일을 열지 못합니다. 이미 열려 있는 에이전트 세션은 다시 연 뒤에 새 MCP와 CLI 매개변수가 적용됩니다.

- **worktree 초기화 제안이 서비스 단위로 동작**: 서비스가 설정된 프로젝트만 대상이 되며(서비스가 없는 프로젝트는 목록에도 제안에도 나오지 않음), 범위는 각 서비스의 `cwd` 수준과 선언된 `envFile`이고 git이 추적하지 않는 설정 파일을 찾습니다. 의존성은 `cwd`에서 위로 올라가며 가장 가까운 lockfile 디렉터리를 봅니다. 저장소 전체의 무시된 파일은 더 이상 스캔하지 않으므로 후보가 훨씬 줄어듭니다. 서비스 하나에는 `devhub worktree-init suggest --service <service>`를 쓰고, `suggest <project>`/`--all`도 서비스 단위로 동작하며 결과에 `services`가 추가됩니다. 기존 `copy`, `deps`, `proposal` 필드는 그대로입니다. 대응하는 API는 `GET /api/worktree-init/suggest?service=<key>`(또는 `repo` + `cwd` + `envFile`, 저장하지 않은 값도 가능)입니다.
- **서비스 수준 worktree 초기화 설정**: 프로세스 서비스에 선택적인 `worktreeInit`(`{ copy, deps }`. `copy`는 서비스 `cwd` 기준의 gitignore 패턴이며 맨 앞의 `/`는 worktree 루트를 뜻합니다. `deps`는 서비스 `cwd`가 속한 의존성 디렉터리에 적용되는 `auto`/`install`/`none` 중 하나의 전략)가 추가되었고, 프로젝트 수준과 **병합**됩니다. `copy`는 합집합이고 `deps`는 같은 디렉터리에 대해 덮어씁니다. 서비스 수준만으로도 초기화가 켜집니다. 기존 설정과 동작은 그대로입니다. 서비스 편집기에 한 번의 클릭으로 "제안 채우기"를 할 수 있는 "worktree 초기화" 섹션이 추가되었습니다. 서비스 수준은 `devhub service update <service> --set 'worktreeInit={...}'`로 기록합니다. 규칙은 [worktree 초기화](docs/en/configuration.md#worktree-initialization)에 있습니다.
- **worktree 초기화 전용 설정 페이지**: 헤더에 새 worktree 초기화 버튼이 생겼습니다(예전에 "더 보기" 메뉴에 있던 일회성 제안 목록이 이 페이지가 되었습니다). 프로젝트마다 카드 하나가 표시되고, 프로젝트 수준 설정(복사 목록, 의존성 전략)을 보고 편집하며, 어떤 서비스가 덮어쓰는지와 병합된 실제 결과를 볼 수 있습니다. "제안 채우기"는 보조 기능일 뿐이며 확인하기 전에는 아무것도 저장되지 않습니다. `GET /api/worktree-init`의 각 프로젝트에 `services`(각 서비스의 덮어쓰기와 `depDir` 포함)와 `effective`(병합된 결과)가 추가되었습니다.

## 0.9.0

**업그레이드 안내**: 0.8.0에서 업데이트하려면 **devhub 서버를 재시작해야 합니다**(코어 변경, `coreVersion` 4이며 관리 중인 서비스는 영향을 받지 않고 pid도 그대로입니다). 설정 파일과 상태 파일의 `schemaVersion`이 2가 되며 **시작할 때 자동으로 변환됩니다**(먼저 `.bak-<시각>`으로 백업되고, 선택적인 필드만 추가될 뿐 데이터는 바뀌지 않습니다). 변환 후에는 예전 버전의 devhub가 이 두 파일을 열지 못합니다. 이미 열려 있는 에이전트 세션은 다시 연 뒤에 새 MCP 도구와 CLI 명령이 적용됩니다.

- **새 worktree 자동 초기화**: 선택적인 새 최상위 `worktreeInit`(프로젝트 이름 → `{ copy, deps }`)이 추가되었습니다. 그 프로젝트의 서비스가 worktree에서 처음 시작될 때(prestart 직전) devhub는 다음 두 가지를 멱등적으로 수행합니다. 메인 체크아웃은 건드리지 않으며, 이를 설정하지 않은 프로젝트는 이전과 똑같이 동작합니다. (1) **설정 파일 복사**: 메인 체크아웃에서 "git이 추적하지 않고 gitignore 패턴에 맞는" 파일(`copy`와 프로젝트 루트의 `.worktreeinclude`)을 복사합니다. 이미 있는 대상은 덮어쓰지 않고, worktree 밖으로 벗어날 수 없으며, 로그에는 경로만 남기고 내용은 남기지 않습니다. (2) **의존성**: npm, pnpm, yarn에서는 lockfile이 같으면 `node_modules`를 메인 체크아웃에 링크하고(Windows에서는 junction, 개발자 모드 불필요), 다르면 링크를 먼저 제거하고 실제로 설치합니다(`npm ci --prefer-offline`, `pnpm install --frozen-lockfile`, `yarn install --frozen-lockfile`/`--immutable`). 시작할 때마다 미리 확인하고, 브랜치를 바꾼 뒤에는 자동으로 변환하며, 링크가 있는 동안에는 설치하지 않습니다. 각 디렉터리는 `auto`, `install`(예: Next.js/Turbopack은 worktree 밖으로의 링크를 거부함), `off` 중 하나로 정할 수 있고, dotnet, uv, go는 기본적으로 권장 명령만 출력합니다. [worktree 초기화](docs/en/configuration.md#worktree-initialization)를 참고하세요.
- **`devhub worktree-init`(show, suggest, set, apply)와 MCP `devhub_worktree_init`**: `suggest --all`은 모든 프로젝트의 메인 체크아웃에 대한 제안을 한 번에 만듭니다(경로만 보고 파일 내용은 읽지 않으며 개수 상한이 있음. `.env*`, `appsettings*.json`, `*.local` 같은 설정 파일 패턴을 고르고 lockfile로 의존성을 감지합니다). 이미 설정이 있는 프로젝트는 표시되며 자동으로 덮어쓰지 않습니다. `set --all --file`은 `suggest --all --json`의 출력을 그대로 받아 여러 프로젝트를 한 번에 기록합니다. `apply`는 기존 worktree에 수동으로 다시 적용합니다. 대응하는 관리 API는 `GET`/`PUT /api/worktree-init`과 `POST /api/worktree-init/:repo/apply`입니다. **관리 UI**: "더 보기 → worktree 초기화"에 모든 프로젝트의 제안(설정 파일 후보와 의존성 전략, 경로만)이 한 번에 나열됩니다. 이미 설정이 있는 프로젝트는 표시되어 덮어쓰지 않으며, 체크한 것들이 함께 적용됩니다.

## 0.8.0

**업그레이드 안내**: 0.7.0에서 업데이트하려면 **devhub 서버를 재시작해야 합니다**(코어 변경, `coreVersion` 3이며 관리 중인 서비스는 영향을 받지 않고 pid도 그대로입니다). **설정 파일과 상태 파일은 변환되지 않습니다.** 이미 열려 있는 에이전트 세션은 다시 연 뒤에 새 MCP와 훅을 불러옵니다. 새 자동 등록을 쓰려면 Codex와 Antigravity는 다시 설치해야 합니다(`docs/en/agents.md` 참고).

- **Codex와 Antigravity가 MCP 서버를 자동 등록**: 플러그인을 설치한 뒤에 `codex mcp add`/`agy mcp add`를 직접 실행할 필요가 없습니다. 실제 설치(Codex 0.172.0, Antigravity 1.5.16)에서 확인한 결과 Codex의 옛 형식(`.codex-plugin/plugin.json`과 `.mcp.json`)은 경로 변수를 펼치지 않아 MCP 서버가 시작되지 않습니다. Codex의 Agent Plugins 형식(루트의 `plugin.json`과 `mcp.json`, `${PLUGIN_ROOT}`, Codex 전용 설정은 `extensions.com.openai` 아래)을 추가했고, Antigravity용으로는 `mcp_config.json`(`${PLUGIN_ROOT}`)을 추가했습니다. Codex는 대략 0.147.0부터 새 형식을 지원하며, 이전 버전을 위해 `.codex-plugin/plugin.json`은 남겨 두었습니다(skill만 되고 MCP는 직접 등록해야 함). 테스트로 두 형식의 동기화를 유지합니다. 참고: Codex의 새 형식은 훅을 불러오지 않으므로 Codex에는 여전히 SessionStart 힌트가 없습니다. Codex와 Antigravity는 플러그인 디렉터리를 cwd로 MCP 서버를 시작하므로 `here`를 쓸 때는 `cwd`를 전달하세요.
- **Antigravity SessionStart 힌트**: 루트에 `hooks.json`을 추가했습니다. `scripts/session-hint.mjs --agy`는 `injectSteps` JSON을 출력하며 Claude Code와 똑같이 동작합니다(autoStart 포함). Claude Code의 출력은 그대로입니다.
- **버전 확인이 새 파일도 포함**: 테스트와 `release.yml`의 태그 검사가 이제 다섯 가지 버전(루트의 `plugin.json` 포함)을 비교합니다.
- **`SECURITY.md` 추가**: GitHub를 통해 취약점을 비공개로 제보하는 방법을 설명합니다(비공개 취약점 보고를 켜 두었습니다). 지원 대상은 최신 버전뿐입니다.
- **Windows에서 devhub 서버를 재시작한 뒤 서비스가 인계되지 않던 문제 수정**: 서비스의 `cmd.exe` 래퍼가 이전에는 devhub와 콘솔을 공유해서 devhub와 함께 종료되었고, 기록되지 않은 자식 프로세스가 남아 재시작 후에 "사용 중"으로 표시되었습니다. 이제는 분리해서 시작하므로 같은 pid로 평소처럼 인계됩니다.
- **Windows에서 컨테이너의 상대 볼륨 수정**: `./seed:/seed`가 `path.join`에 의해 양쪽 모두 백슬래시로 바뀌었습니다(`...\seed:\seed`). 이제는 호스트 쪽만 변환하고 컨테이너 쪽과 `:ro` 같은 접미사는 적은 그대로 둡니다.
- **주입된 플랫폼과 호스트 경로가 섞이던 문제 수정**: POSIX 플랫폼으로 만든 `createPlatform`에서는 `~/.local/bin`과 기본 설정 경로가 항상 POSIX 구분자를 쓰고, 버전 파일의 `source`도 Windows에서 `/`로 표시됩니다.
- **Windows CI가 필수로 통과해야 함**: 테스트가 크로스 플랫폼이 되었습니다(가짜 외부 명령은 `.cmd`를 쓰고, 권한 비트는 POSIX에서만 확인하며, 경로는 플랫폼 함수로 비교). Windows가 제공할 수 없는 프로세스 그룹과 podman 테스트는 사유와 함께 명시적으로 건너뜁니다.

## 0.7.0

**업그레이드 안내**: 0.6.0에서 업데이트하려면 **devhub 서버를 재시작해야 합니다**(코어 변경: 새 버전 확인이 이제 `fetch`로 GitHub를 읽습니다. 관리 중인 서비스는 영향을 받지 않고 pid도 그대로입니다). **설정 파일과 상태 파일은 변환되지 않습니다**(형식 버전은 그대로). 이미 열려 있는 에이전트 세션은 다시 연 뒤에 새 MCP 매개변수가 적용됩니다. **배포처가 옮겨졌습니다**: 0.7.0부터 릴리스는 GitHub에서만 공개되고 옛 소스는 더 이상 갱신되지 않으므로 **기존 사용자는 직접 이전해야 합니다**(아래 "배포처를 GitHub로 이전" 참고).

- **배포처를 GitHub로 이전**: 저장소가 <https://github.com/vantist/DevHub>로 옮겨졌습니다(기록을 정리해 다시 시작했으므로 커밋 해시는 옛 소스와 다릅니다). 옛 코드베이스에는 더 이상 푸시하지 않습니다. 설치는 `owner/repo` 줄임 표기로 합니다: `claude plugin marketplace add vantist/DevHub`, `codex plugin marketplace add vantist/DevHub`, `agy plugin install https://github.com/vantist/DevHub`. `marketplace.json`은 여전히 같은 저장소 안의 상대 경로를 씁니다. **옛 소스에서 설치했다면** 0.6.x의 버전 확인은 새 버전에 닿지 못해 알려 주지 않으므로 다음을 실행하세요:

```sh
# Claude Code (takes effect after reopening)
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

  설정, 서비스, 감사 로그(`~/.config/devhub`)는 영향을 받지 않습니다. `autoUpdate`를 켜 두었다면 이전한 뒤에 `devhub plugin autoupdate on`을 한 번 더 실행하세요. `settings.json`에 남아 있는 옛 소스가 `vantist/DevHub`로 바뀝니다(다른 설정은 유지됨). 0.7.0부터는 `devhub plugin check`나 SessionStart 훅이 Claude Code에 등록된 마켓플레이스 소스가 `vantist/DevHub`가 아님을(로컬 디렉터리는 제외) 발견하면, 원격에 연결할 수 없을 때도 이 이전 명령을 덧붙입니다. 자세한 내용은 `docs/en/agents.md`의 "Migrating from the old source"에 있습니다.
- **새 버전 확인이 GitHub raw를 사용**: `devhub plugin check`, SessionStart 훅, 관리 UI는 `raw.githubusercontent.com`에서 `fetch`로 `.claude-plugin/plugin.json`과 `package.json`을 읽습니다(git 불필요, 임시 저장소 불필요, 시간 제한 8초). 실패했을 때(네트워크 없음, 프록시에 막힘)에만 이전의 git shallow fetch로 돌아갑니다. `devhub plugin autoupdate on`이 추가하는 마켓플레이스 항목은 이제 `{source: "github", repo: "vantist/DevHub"}`를 씁니다.
- **GitHub Actions**: `test.yml`(macOS, Linux, Windows에서 현재 LTS Node로 `npm test` 실행. Windows는 아직 통과하지 못해 보고만 하고 막지는 않음), `pages.yml`(랜딩 페이지를 GitHub Pages에 배포), `codeql.yml`(JavaScript 스캔), `release.yml`(`vX.Y.Z` 태그에서 버전 일관성을 확인하고 테스트를 실행한 뒤 `CHANGELOG.md`의 해당 버전 섹션으로 GitHub Release를 생성)을 추가했고, Dependabot(npm과 github-actions, 매주)도 추가했습니다.
- **랜딩 페이지를 GitHub Pages로 공개**: 사용자 지정 도메인은 여전히 `devhub.vantist.dev`입니다. Cloudflare Workers의 `npm run deploy:site`와 wrangler 흐름을 없애고 `npm run build:site`(`site/`를 펼치고 민감한 정보를 검사함. Pages 워크플로와 공용)로 대체했습니다.
- **예시와 문서 정리**: 예시, 테스트, 문서는 중립적인 이름(`demoapi`, `web`)을 쓰고, 특정 네트워크 환경에만 해당하는 설명은 삭제했습니다.
- **예약을 기다릴 수 있음: `--wait-claim <duration>`**: 다른 세션이 예약을 가지고 있을 때 `claim`, `start`/`stop`/`restart`(`--here`의 자동 예약 포함), `project`, `stack`은 보유자가 해제하거나 예약이 만료될 때까지 기다린 뒤 예약을 얻고 계속 진행할 수 있습니다. 형식은 `--ttl`과 같고 상한은 30분입니다. 시간 초과 시에는 이전처럼 종료 코드 5로 끝나며 얼마나 기다렸는지와 누가 가지고 있는지를 알려 줍니다. 폴링(몇 초에 지터를 더한 간격)이며, 기다리는 쪽이 여럿일 때 누가 먼저 얻는지는 보장되지 않고, 획득은 한 번의 원자적인 서버 요청입니다. 기다리는 동안에는 예약을 쥐고 있지 않으며 Ctrl+C를 눌러도 아무것도 남지 않습니다. `--json`에는 `waitedMs`가 추가됩니다. MCP 매개변수는 `waitClaim`(`devhub_claim`, `devhub_ops`, `devhub_project`, `devhub_stack`)이고 상한은 5분입니다. 이 옵션을 `--wait`로 이름 짓지 않은 것은 그 이름이 이미 "서비스가 준비될 때까지 기다림"을 뜻하기 때문입니다. 지정하지 않으면 동작은 그대로입니다. MCP 호출이 취소되거나(`notifications/cancelled`) 클라이언트의 연결이 끊어지면(stdin 닫힘) 기다림이 즉시 멈추고 원래 작업은 실행되지 않으며 예약도 남지 않습니다. 호출 전체의 시간 제한도 기다림을 멈춥니다.

## 0.6.0

**업그레이드 안내**: 0.5.0에서 업데이트할 때는 **devhub 서버를 재시작할 필요가 없고**(코어 파일은 그대로이며 `coreVersion`은 1 그대로), **설정 파일과 상태 파일은 변환되지 않습니다**(형식 버전은 그대로). 이미 열려 있는 에이전트 세션은 다시 연 뒤에 새 MCP 도구가 적용됩니다. **더 엄격해진 동작**: 예전 MCP `devhub_restart`와 `devhub_start`에서 `switch`로 worktree를 바꾸려면 이제 `confirm: true`가 필요하며, 없으면 오류를 반환하고 CLI를 호출하지 않습니다.

- **MCP 서버가 CLI와 대응하며 범주별로 묶임**: 이전의 도구 9개는 흔한 작업만 다뤘지만, 이제는 묶인 도구 13개가 `action` 매개변수로 하위 작업을 고르며 CLI의 모든 기능을 다룹니다(`devhub_ops`, `devhub_observe`, `devhub_claim`, `devhub_project`, `devhub_stack`, `devhub_service`, `devhub_proxy`, `devhub_tls`, `devhub_ca`, `devhub_machine`, `devhub_server`, `devhub_config`, `devhub_plugin`). `--yes`가 필요한 작업(서비스와 스택 삭제, `proxy renew`, `tls apply`, `machine stop`, `override`가 있는 `release`, `switch`, `server restart`)은 MCP에서 `confirm: true`가 필요하며, 없으면 오류를 반환하고 CLI를 호출하지 않습니다. 읽기 전용 그룹에는 `readOnlyHint`를, 파괴적인 작업이 있는 그룹에는 `destructiveHint`를 붙였습니다. 일부러 제공하지 않는 것: 토큰 쓰기, `logs --follow`(대신 `since`로 폴링), `service show --reveal`(MCP는 항상 가림). **하위 호환**: 예전 도구 9개의 이름과 매개변수는 계속 동작하며(`tools/list`에는 더 이상 나오지 않음), 엄격해진 것은 `switch`로 worktree를 바꾸는 데 `confirm: true`가 필요해졌다는 점뿐입니다. `docs/cli-parity.md`에는 "MCP" 열이 추가되었고 `test/cli-parity.test.mjs`는 `mcp.mjs`를 분석해 모든 행이 실제로 있는 도구와 액션을 가리키도록 강제합니다. `docs/en/agents.md`와 skill에는 "MCP가 있는 클라이언트는 MCP를 우선하고 CLI는 대체 수단으로 쓰며, 한 에이전트에서 둘을 섞어 쓰지 않는다(행위자와 예약 세션이 다름. 필요하면 `DEVHUB_SESSION`을 설정)"라고 적었습니다. 바뀐 것은 MCP, 문서, skill뿐이므로 **devhub 서버를 재시작할 필요가 없습니다**(MCP 서버 프로세스가 다음에 시작될 때 적용되며, 열려 있는 세션은 다시 연 뒤에 새 도구가 보입니다).

- **"테스트 알림 보내기"가 아무 일도 하지 않고 메시지도 없던 문제 수정**: 실패 이유는 이전에는 콘솔에만 나갔습니다. 이제는 누를 때 권한을 다시 확인하고 결과를 패널에 표시합니다. 차단됨, 안전하지 않은 출처, 브라우저가 생성을 거부함(오류 포함), 브라우저가 표시되었다고 보고하지 않음에 각각 분명한 설명이 있고, macOS 시스템 알림이 꺼져 있거나 집중 모드처럼 브라우저가 감지할 수 없는 경우에는 점검 목록이 함께 나옵니다. 페이지로 돌아오면 권한을 자동으로 다시 읽습니다. UI만 바뀌었으므로 재시작은 필요 없습니다.

## 0.5.0

**업그레이드 안내**: 0.4.0에서 업데이트하려면 **devhub 서버를 재시작해야 하며**(코어 변경, 관리 중인 서비스는 영향을 받지 않고 pid도 그대로입니다), **설정 파일과 상태 파일은 시작할 때 자동으로 변환됩니다**(먼저 `<파일 이름>.bak-<시각>`으로 백업됩니다).

- **업데이트에 재시작은 필요 없고 코어 변경만 필요**: 관리 UI는 코어와 호환되는 설치된 최신 플러그인 버전 디렉터리에서 서버가 제공합니다(`assets.mjs`). 플러그인을 업데이트하면 페이지가 변화를 감지해 "UI가 업데이트되었습니다"를 표시하고, 새로 고치면 적용됩니다. CLI, MCP, 훅, skill은 어차피 새 프로세스입니다. 각 버전은 `package.json`의 `devhub.coreVersion`으로 코어 버전을 선언하며(코어 파일 = `devhub.mjs`에서 아래로 import되는 `.mjs` 파일), 업데이트 힌트(헤더 알약, `/api/update`, SessionStart 훅, `devhub plugin check`, `server status`)는 각각 "재시작 불필요, 새로 고치기만 하세요", "devhub 서버를 재시작해야 합니다(서비스는 영향 없음)", "서버 재시작 필요", "UI가 업데이트되었습니다"라고 알려 줍니다. `scripts/core-hash.mjs --bump`로 코어 버전을 올리고 릴리스 테스트가 이를 확인합니다. devhub 서버를 재시작해도 관리 중인 프로세스가 멈추는 일은 원래 없습니다(각자 자기 프로세스 그룹에서 실행되고 pid는 `state.json`에 기록되며 새 서버가 이를 인계받습니다. 테스트에서 pid는 그대로였고 연결도 끊기지 않았습니다). 문서에는 이 동작과 한계도 설명했습니다. **이번 업데이트에는 재시작이 필요합니다**(코어 변경).
- **설정과 상태 형식 버전 및 마이그레이션**: `services.json`과 `state.json`에 최상위 `schemaVersion`이 추가되었습니다(`migrate.mjs`). 옛 형식은 `<파일 이름>.bak-<시각>`으로 백업된 뒤 불러올 때 자동으로 변환됩니다(멱등). `rewriteHeaders` → `responseHeaders`와 컨테이너의 `readyCmd` → `healthcheck.exec`도 같은 마이그레이션에 넣었습니다. 실행 중인 버전보다 새로운 형식은 업그레이드 안내와 함께 시작과 쓰기를 거부합니다(설정을 편집하는 CLI 명령도 거부). 업데이트 힌트에는 "설정은 시작할 때 변환됩니다"가 표시됩니다. **이번 업데이트는 설정 파일과 상태 파일을 변환합니다**(백업 후).
- **관리 API 프로토콜 버전**: `/api/server`가 `coreVersion`, `apiVersion`, 설정과 상태 형식 버전을 보고하고, CLI는 `X-Devhub-Api`를 보냅니다. 새 CLI가 API가 없는 옛 서버를 만나면 `devhub server restart`가 필요하다고 설명합니다. 옛 CLI(0.3.x, 0.4.0)는 새 서버에 대해서도 계속 동작하며, 나중에 옛 CLI 지원을 중단하면 업데이트 방법이 담긴 426을 받습니다.
- **릴리스 체크리스트와 테스트**: `docs/en/development.md`에 "릴리스 전 호환성 및 마이그레이션 체크리스트"가 추가되었습니다. 옛 버전(0.3.2, 0.4.0)의 설정과 상태 픽스처로 불러오기 테스트를 추가했고, 플러그인 버전 디렉터리 두 개를 흉내 내는 종단 간 테스트(UI만 바뀌면 재시작 불필요, 코어 변경은 재시작을 안내하면서 관리 중인 pid는 그대로, 더 새로운 형식은 거부)도 추가했습니다.
- **랜딩 페이지와 문서를 번체 중국어와 영어로 제공**: 랜딩 페이지에 영어 `/en/`이 추가되었습니다(헤더에 언어 전환이 있는 완전한 정적 페이지 두 개). README와 `docs/`에는 영어판(`README.en.md`, `docs/en/`)이 추가되었고, 새 [용어집](docs/en/glossary.md)이 번역을 고정하며, `test/i18n.test.mjs`가 영어 파일이 모두 있는지, 두 언어의 구조가 같은지, 잘못된 용어가 남아 있지 않은지를 확인합니다. 당시 변경 기록은 번체 중국어뿐이었습니다(영어 변경 기록은 나중에 추가되었습니다).
- **관리 API 토큰(선택)**: `devhub server token on|off|regenerate|url`(또는 `server.requireToken: true` 설정). 기본값은 꺼짐이며 동작은 이전과 같습니다. 켜면 0600 `admin.token`이 만들어지고 CLI, MCP, 플러그인이 자동으로 읽어 `X-Devhub-Token`으로 보냅니다. 웹 UI는 첫 로그인에서 `?token=`을 `HttpOnly; SameSite=Strict` 쿠키(프록시를 거치면 `Secure`, 경로는 `/devhub`로 제한)로 교환합니다. 다시 생성할 수 있고, 토큰이 없을 때의 오류에는 얻는 방법이 설명됩니다.
- **`server.adminViaProxy`**: 기본값은 `true`이며 `false`로 설정하면(`devhub server proxy-admin off` 또는 설정 패널의 체크박스) 프록시 도메인의 `/devhub/`가 404를 반환하고 관리 UI는 `http://127.0.0.1:4999`에서만 접근할 수 있습니다.
- **환경 변수 값을 기본적으로 가림**: `GET /api/state`와 `devhub service show`의 `env`, `environment`, `build.args`는 기본적으로 `***`로 가려집니다. `--reveal`(API는 `?reveal=1`)로 실제 값을 표시합니다. 값이 `***`인 필드를 저장하면 설명과 함께 거부됩니다. UI 편집 폼은 실제 값을 자동으로 가져오고, `service update --set`은 실제 값에서 시작합니다.
- **보안 검토에서 나온 수정**: 모든 관리 UI 응답에 `Content-Security-Policy`, `X-Frame-Options: DENY` 등의 헤더를 붙였습니다(임베드를 통한 클릭재킹 방지). 브라우저가 크로스 사이트(`Sec-Fetch-Site`)로 표시한 탐색이 아닌 요청은 거부합니다. 경로 검증은 Windows 드라이브 문자와 맨 앞의 백슬래시를 막습니다. 서비스 키는 더 이상 프로토타입 체인 이름(`constructor` 등)과 일치하지 않습니다. 잘못된 퍼센트 인코딩은 500 대신 400을 반환합니다. 설정 내보내기와 환경 스냅샷은 URL 안의 자격 증명(`postgres://u:***@host`)도 가리고 더 많은 비밀 필드 이름(dsn, jwt, cookie…)을 다룹니다. 상태와 로그 디렉터리는 0700, 파일은 0600입니다. UI의 `esc`는 작은따옴표를 처리합니다. 위협 모델과 알려진 절충은 [개발과 유지보수](docs/en/development.md#security-model)에 있습니다.
- **테스트 안정성**: 통합 테스트는 고정된 sleep 대신 조건 대기와 5초 시작 제한을 사용하므로 부하가 걸려도 간헐적으로 실패하지 않습니다.

## 0.4.0

- **MCP 서버**: `devhub mcp`로 에이전트가 서비스를 직접 조회하고 조작할 수 있습니다(`devhub_status`, `devhub_env` 등).
- **의존성과 헬스 체크**: `dependsOn`(`service_started`/`service_healthy`)과 `healthcheck`(http/tcp/exec). 스택은 의존 순서대로 시작합니다.
- **HTTPS 인증서**: devhub의 자체 서명 로컬 CA(도메인도 토큰도 불필요)와 직접 가져온 인증서 파일이 추가되어, Let's Encrypt와 함께 세 가지 중에서 고를 수 있습니다.
- **고급 리버스 프록시**: 서브도메인 라우팅(`host`), 접두사 재작성(`rewritePrefix`), 요청과 응답 헤더 조작, Host와 `X-Forwarded-*` 옵션, 업스트림 시간 제한, 브라우저 쪽 HTTP/2, 백엔드가 실행 중이 아닐 때의 설명 페이지. 모두 UI에서 편집할 수 있습니다.
- **Containerfile/Dockerfile로 빌드하는 컨테이너**: `build` 필드, 컨텍스트 내용의 해시로 재빌드 여부 결정, 빌드 출력을 로그 패널에 표시, 시간 제한과 취소.
- **통일된 준비 완료 모델과 재현 가능한 환경**: 컨테이너에도 `healthcheck`를 설정할 수 있습니다. 프로세스 서비스에는 `envFile`과 `requires`(`.nvmrc`, `global.json`, `.tool-versions`, `mise.toml`을 읽으며 경고만 함)를 설정할 수 있습니다. `devhub env`, UI 환경 스냅샷, MCP `devhub_env`(민감한 값은 가림).
- **더 슬림해진 편집 폼**: 서비스 편집기는 기본적으로 필수 필드만 보여 주고, 선택 필드는 주제별(환경, 준비 완료와 의존성, 고급 라우팅, prestart, 빌드, 컨테이너 옵션, 표시)로 접히는 그룹에 모여 있습니다. 제목 옆에는 설정된 필드 수가 표시되고 값이 있으면 자동으로 펼쳐집니다. 환경 스냅샷은 버튼을 눌렀을 때만 표시됩니다. 저장되는 내용은 그대로입니다.
- **관리 UI의 새 버전 힌트**: 백그라운드에서 원격 버전을 확인하고, 헤더에 업데이트 알약을 표시하며, devhub를 설치한 방식에 맞는 업데이트 방법을 안내합니다. `DEVHUB_NO_UPDATE_CHECK=1`로 끌 수 있습니다.
- **플러그인 자동 업데이트**: `devhub plugin autoupdate`/`check`와 `/devhub:update`. SessionStart 훅이 새 버전을 알립니다.
- **worktree를 바꾼 뒤의 "전체 재시작" 수정**: 스택 카드에서 새 worktree를 선택하고 멤버가 다른 스택에서 사용 중인 상태로 "전체 재시작" 또는 "나머지 시작"을 누르면, 충돌 패널은 이제 "새 worktree로 전환하고 재시작"을 기본으로 하고 "현재 worktree 유지"를 보조 선택지로 두며, 차이를 선택지 문구에 분명히 적었습니다. 버튼은 동작에 따라 "확인하고 재시작"으로 표시됩니다. 프로젝트 행의 충돌 패널도 같습니다.
- **합쳐진 응답 헤더 필드**: 예전 `rewriteHeaders`(부분 문자열 치환)는 `responseHeaders`로 합쳐졌습니다. 값은 문자열(설정), `null`(제거), `[{from,to}]`(부분 문자열 치환)가 될 수 있습니다. 예전 설정 파일은 그대로 계속 동작하고, UI에서 저장하면 새 필드만 남으므로 UI에서는 한 곳으로 모입니다.

## 0.3.3

- **MCP 서버, 플러그인 자동 업데이트, 새 버전 확인**: `devhub mcp`가 상태와 관리 도구를 제공합니다. 플러그인 자동 업데이트와 새 버전 힌트, 관리 UI의 새 버전 확인. (0.4.0의 같은 이름의 항목을 참고하세요. 두 버전이 릴리스 노트를 공유합니다.)
- **서비스 의존성과 헬스 체크**: `dependsOn`과 `healthcheck`를 추가했습니다.
- **로컬 자체 서명 CA**: `tls.mode`에 `local-ca`와 `custom`(직접 가져온 인증서)이 추가되었습니다.

## 0.3.2

버전 번호가 붙은 첫 번째 버전으로, 버전을 붙이기 전에 만든 모든 기능을 포함합니다.

- **로컬 개발 서버 런처**: 서비스 매트릭스, 스택 시작과 중지, 여러 worktree 전환, 관리 UI, 로그 창.
- **내장 HTTPS 리버스 프록시**: Let's Encrypt(Cloudflare와 DuckDNS의 DNS-01)를 지원하며 Caddy를 대체합니다.
- **Podman/Docker 컨테이너 서비스**: 프로세스 서비스와 시작과 중지, 상태, 스택을 공유합니다.
- **`devhub` CLI와 skill**: 에이전트가 서비스를 재시작하고 관리할 수 있습니다. 행위자 레이블, 감사 로그, 예약 메커니즘이 추가되었습니다.
- **에이전트 플러그인**: Claude Code, Codex, Antigravity가 저장소에서 skill, CLI, 명령을 설치합니다. 새 `devhub server` 명령은 플러그인 디렉터리에서 서버를 시작, 중지, 재시작합니다. CLI와 UI 기능이 맞춰졌고, 외부 명령 호출은 서버를 느리게 하지 못하도록 제한됩니다.
- **Windows 네이티브 지원**: 플랫폼 계층이 OS 차이를 한곳에 모으고, Windows 인수 체크리스트가 있습니다.
- **공용 디자인 시스템과 랜딩 페이지**: 관리 UI와 랜딩 페이지가 한 벌의 디자인 토큰을 공유합니다.
