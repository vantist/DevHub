---
title: "개발과 유지보수"
---

[← README로 돌아가기](../../README.ko.md)｜[문서 목차](README.md)｜[繁體中文](../development.md)｜[English](../en/development.md)

# 개발과 유지보수

목차: [테스트](#테스트)・[파일 구조](#파일-구조)・[보안 모델](#보안-모델)・[디자인 시스템](#디자인-시스템)・[소개 페이지 배포](#소개-페이지-배포)・[문서 사이트](#문서-사이트)・[문서 다국어 지원](#문서-다국어-지원)・[관리 UI 다국어 지원](#관리-ui-다국어-지원)・[릴리스와 버전 관리](#릴리스와-버전-관리)

## 테스트

```sh
npm ci
node --test test/    # 테스트 실행
```

테스트에는 문서 링크 검사(`test/docs-links.test.mjs`)가 포함됩니다. README, `docs/*.md`, `skills/`, `commands/`, `site/index.html` 안의 상대 링크와 앵커는 존재하는 파일과 제목을 가리켜야 합니다. 문서나 제목을 추가하거나 이름을 바꾼 뒤에 실행하세요.

**CI**: `.github/workflows/test.yml`은 push와 PR마다 Linux, macOS, Windows(현재 LTS Node)에서 `npm test`를 실행합니다. 세 곳 모두 통과해야 합니다. POSIX에만 있는 동작은 테스트에서 이유와 함께 명시적으로 건너뜁니다: 프로세스 그룹과 SIGTERM/SIGKILL(`stop.test.mjs`. Windows는 taskkill 사용), 파일 권한 비트(`assertMode`. Windows는 icacls 사용), `execFile`이 직접 실행할 수 있는 `podman`(`podman*.test.mjs`와 `cli-admin.test.mjs`의 컨테이너 테스트. 가짜 podman은 shebang 스크립트이며 Windows에는 대응하는 `.exe`가 없음). `orca` 같은 가짜 외부 명령은 Windows에서 `.cmd` 래퍼로 작성됩니다(`test/platform-helpers.mjs`의 `writeFakeBin`). `.gitattributes`가 LF로 고정하므로 CRLF가 코어 파일 해시와 문서 형식 테스트를 깨뜨리지 않습니다. Windows 인수 실행은 여전히 [windows-acceptance.md](windows-acceptance.md)에서 추적합니다.

통합 테스트에서 조건이 성립하기를 기다릴 때는 항상 `test/wait.mjs`의 `waitFor(fn, {timeout, what})`(조건이 성립할 때까지 폴링하고 타임아웃되면 예외를 던짐)를 쓰세요. 고정된 `sleep`이나 횟수가 제한된 반복문은 쓰지 마세요. 부하가 높을 때 전자는 느려질 뿐이지만 후자는 간헐적으로 실패합니다.

## 파일 구조

소스 파일은 용도별로 `src/` 아래에 묶여 있습니다: `src/server/`(서버 전용), `src/cli/`(CLI와 MCP), `src/shared/`(CLI와 서버가 공유), `src/ui/`(관리 UI. 브라우저와 테스트가 공유하는 모듈 포함). 저장소 루트에는 agent가 정해진 위치에서 기대하는 파일과 `devhub.mjs`만 남겨 둡니다. 아래 표의 `.mjs` 경로는 달리 적지 않은 한 모두 `src/` 아래입니다.

| 파일 | 설명 |
|---|---|
| `devhub.mjs`, `src/server/main.mjs` | 메인 프로그램: HTTP 서버, 관리 API, 프로세스 관리, 스택, 프록시 시작 순서. 루트의 `devhub.mjs`는 두 줄짜리 shim입니다(장기적인 진입점: `node devhub.mjs`, 실행 사본과 프로세스 식별이 모두 이에 의존). 구현은 `src/server/main.mjs`에 있습니다 |
| `src/ui/index.html`, `src/ui/tokens.css`, `src/ui/assets/` | 관리 UI(단일 파일, 빌드 단계 없음), 디자인 tokens, 아이콘 |
| `src/ui/i18n.mjs`, `src/ui/i18n/*.mjs` | 관리 UI 다국어 지원: `t()`, 언어 감지, zh-TW／en／ja／ko 로케일 파일([관리 UI 다국어 지원](#관리-ui-다국어-지원) 참고) |
| `src/shared/platform.mjs` | 플랫폼 계층: port 리스너, 프로세스 이름, 시작／중지, 경로, 파일 권한, 바인딩 주소에서의 운영 체제(POSIX／Windows) 차이 |
| `src/server/worktreeinit.mjs` | 새 worktree의 자동 초기화(의존성 없음. git, 파일 시스템, 설치 명령은 주입 가능): 패턴 검증, git으로 "무시되고 패턴에 일치하는" 파일 대조, 안전한 복사, 자동 제안, `node_modules` 링크／설치 전환. API와 CLI(`worktree-init`)는 `src/server/main.mjs`와 `src/cli/cli.mjs`에 있습니다 |
| `src/server/suggest.mjs` | 아직 devhub에 없는 프로젝트 감지(읽기 전용, 파일 시스템 주입 가능): package.json, launchSettings.json, Python, compose, Procfile, `.env`의 `PORT`를 스캔해 근거와 신뢰도가 있는 후보 설정을 만듭니다. 의존성 감지는 `worktreeinit.mjs`의 `detectDep`을 재사용합니다. `devhub service suggest`와 SessionStart hook이 사용합니다 |
| `src/server/restore.mjs` | 시작 시 복원: 부팅 시각 판정과 `server.restoreOnBoot`. 복원 흐름(`onServerStart`, `restoreServices`)은 `src/server/main.mjs` |
| `src/server/worktrees.mjs` | Orca가 없을 때 설정의 `repos`에서 `git worktree list --porcelain`으로 worktree를 가져옵니다 |
| `src/server/proxy.mjs` | 내장 리버스 프록시: 경로 대조, HTTP／WebSocket 전달 |
| `src/server/proxypages.mjs` | 프록시 설명 페이지(경로 없음, 백엔드에 연결할 수 없음): 최소한의 4개 언어 사전, `Accept-Language` 선택, 자체 완결 HTML |
| `src/server/certs.mjs` | Let's Encrypt(DNS-01) 인증서 발급, 저장, 갱신. Cloudflare 공급자 |
| `src/server/dnsproviders.mjs` | DNS 공급자 선택과 DuckDNS 구현(TXT와 A 레코드 설정／삭제, 전파 대기), 공개 DoH로 A 레코드 조회 |
| `src/server/dnswire.mjs` | 최소한의 DNS 패킷 조회: 로컬 DNS 리졸버에 직접 물어 rcode와 SOA를 얻어 네거티브 캐시와 리바인딩 보호를 구분합니다 |
| `src/server/netproxy.mjs` | `HTTPS_PROXY`／`HTTP_PROXY`／`NO_PROXY` 지원 |
| `src/shared/config.mjs` | 설정 파일 위치와 처음 만들기 |
| `src/server/security.mjs` | 관리 API의 Host／Origin／헤더 검사 |
| `src/server/svc.mjs` | 서비스 편집 검증, prestart 판단 |
| `src/shared/health.mjs` | `dependsOn` 해석과 의존성 순서, `healthcheck` 검증과 프로브, 지속적인 상태 |
| `src/cli/cli.mjs`, `bin/devhub.mjs` | devhub CLI(관리 API의 얇은 클라이언트)와 진입점 |
| `src/cli/cli-admin.mjs`, `src/cli/cliutil.mjs`, `src/cli/clihelp.mjs` | CLI의 프록시／인증서／machine／설정 명령, 공유 도구(종료 코드, `--set`, `--yes` 확인), 그룹화된 도움말. CLI는 의존성이 없는 이 파일들만 import합니다 |
| `src/cli/mcp.mjs` | `devhub mcp`: stdio MCP 서버. 범주별로 묶인 도구(`action` 매개변수가 하위 작업을 고름)가 CLI 인자를 만든 뒤 `src/cli/cli.mjs`의 `main`을 호출합니다. 의존성 없음(공식 SDK는 `test/mcp.test.mjs`에서 클라이언트로만 사용) |
| `src/shared/release.mjs`, `src/server/assets.mjs`, `src/server/migrate.mjs` | 재시작 없는 업데이트를 지탱하는 세 부분: `src/shared/release.mjs`(코어 파일 목록과 해시, `coreVersion` 비교, 관리 API 프로토콜 버전과 게이트), `src/server/assets.mjs`(서버가 설치된, 코어가 호환되는 가장 새로운 버전 디렉터리에서 UI 자산을 제공), `src/server/migrate.mjs`(`services.json`／`state.json`의 `schemaVersion`과 마이그레이션, 백업, 더 새로운 형식 거부). `scripts/core-hash.mjs`는 `coreVersion`을 올립니다 |
| `src/shared/paths.mjs` | 프로젝트 루트(`ROOT`)의 단일 출처: 파일에서 위로 올라가며 `package.json`을 찾으므로 파일을 하위 디렉터리로 옮겨도 바꿀 것이 없습니다. 다른 파일은 `import.meta.url`로 루트를 직접 도출하지 마세요 |
| `src/shared/serverctl.mjs` | `devhub server`의 로직: server.json, 단일 인스턴스 감지, 백그라운드 시작／중지, autoStart. CLI와 서버가 공유하며 의존성 없음 |
| `src/ui/notify.mjs` | 브라우저 알림의 순수 로직(브라우저와 테스트가 공유): `diffState`는 전후 상태에서 이벤트를 만들고, `createNotifier`는 설정／탭 가시성／디바운스로 전송 여부를 결정하며, `notifySupport`는 사용 가능 여부를 판단합니다. Notification 호출과 설정 저장은 `src/ui/index.html`에 있습니다 |
| `src/server/updatecheck.mjs` | 관리 UI의 새 버전 확인 서비스: 자식 프로세스로 `src/cli/pluginupdate.mjs --refresh`를 실행하고(이벤트 루프를 막지 않음) `GET /api/update`와 `POST /api/update/check`를 제공합니다. 자동 확인은 한 시간에 한 번, 수동 확인은 10초 간격이며 `DEVHUB_NO_UPDATE_CHECK=1`로 끌 수 있습니다 |
| `src/cli/pluginupdate.mjs` | plugin 자동 업데이트: Claude Code `settings.json`의 autoUpdate 스위치(멱등, 백업 포함)와 원격 버전 확인(캐시, 백그라운드). CLI의 `devhub plugin`과 SessionStart hook이 공유하며 의존성 없음 |
| `src/server/plugins.mjs` | 각 agent(Claude Code, Codex, Antigravity, git clone)의 devhub plugin 감지와 업데이트: 파일을 읽기만 해서 버전과 서버의 소스를 감지하고 업데이트에는 공식 CLI(`claude`, `codex`, `agy`, `git`)를 실행합니다. agent 설정 파일은 수정하지 않습니다. `GET /api/plugins`와 `POST /api/plugins/update`를 제공하며 CLI의 `devhub plugin list / update`와 MCP의 `devhub_plugin`이 공유합니다. 의존성 없음 |
| `packages/installer/` | npm 패키지 `@vantist/devhub`(`npx @vantist/devhub install`): PATH에서 `claude`, `codex`, `agy`를 찾아 공식 plugin 설치·업데이트·제거 명령을 대신 실행하며 설정 파일은 수정하지 않습니다. 자체 `package.json`을 가지며 의존성이 없고 repo의 다른 파일에 의존하지 않습니다(배포 대상은 `bin/`, `src/`뿐). 테스트는 `test/installer.test.mjs` |
| `scripts/session-hint.mjs` | Claude Code의 SessionStart hook: devhub의 상태를 알리고 autoStart가 켜져 있으면 시작합니다 |
| `src/server/audit.mjs`, `src/server/claims.mjs` | 작업 감사 로그, agent claim |
| `skills/devhub/SKILL.md`, `skills/devhub/references/` | agent용 skill: 메인 파일에는 항상 필요한 흐름과 규칙만 두고 나머지는 references(영어)로 나눴습니다 |
| `src/shared/lib.mjs`, `src/ui/stackstate.mjs` | 스택 확장, 시작／중지 계획, GitLab 이름 등의 순수 로직 |
| `config/services.example.json` | 설정 예시 |
| `docs-site/` | 문서 사이트(Astro Starlight, 별도 패키지. `docs/`를 직접 읽음): `astro.config.mjs`(언어, 사이드바), `src/plugins/remark-docs.mjs`(링크 다시 쓰기), `scripts/check-dist.mjs`(빌드 결과 검사). [문서 사이트](#문서-사이트) 참고 |
| `site/index.html`, `site/en/index.html` | 소개 페이지: 번체 중국어(`/`)와 영어(`/en/`) 각각 완전한 정적 페이지 하나씩이며 `site/site.css`, `site/site.js`, 이미지를 공유하고 외부 리소스는 없습니다 |
| `test/` | 단위 및 통합 테스트(`test/fixtures`에는 일반적인 예시 경로가 있음) |

개인 설정, 인증서, `cf.env`, `.devhub/`(상태, 로그, 캐시)는 repo 밖에 있거나 `.gitignore`에 올라 있습니다.

## 보안 모델

**위협 모델**: devhub는 임의의 명령을 시작할 수 있는 상주 로컬 서비스이므로 지키는 것은 "누가 관리 API에 명령을 내릴 수 있는가"입니다.

| 누가 | 무엇에 닿을 수 있는가 | 방어 |
|---|---|---|
| 같은 네트워크 세그먼트의 컴퓨터 | 관리 API는 127.0.0.1에만 바인딩됩니다. macOS에서는 프록시가 모든 인터페이스에 바인딩되지만(OS 제한) 연결 계층이 127.0.0.1／::1 이외의 출처를 버립니다 | 연결할 수 없음 |
| 브라우저 안의 임의의 웹사이트 | `http://127.0.0.1:4999`에 fetch／폼／img／iframe을 보낼 수 있음 | Origin, Sec-Fetch-Site, 사용자 지정 헤더와 JSON, frame-ancestors, CORS 헤더를 보내지 않음 |
| DNS 리바인딩 웹사이트 | 127.0.0.1로 해석되는 도메인 | Host 허용 목록. 프록시의 TLS 인증서에는 다른 도메인이 없음 |
| 로컬의 다른 프로세스／같은 컴퓨터의 다른 사용자 | 127.0.0.1:4999에 직접 연결할 수 있음 | 기본적으로 **방어하지 않음**(소유자 권한과 같음). 공유 호스트에서는 `server.requireToken`을 켜세요("관리 API token" 참고) |
| 같은 도메인의 다른 개발 서비스(프록시 `/other-path`) | `/devhub/`와 같은 출처 | 기본적으로 **방어하지 않음**. `server.adminViaProxy: false`로 프록시 진입점을 끄거나 token을 켜세요(쿠키는 `/devhub` 경로로 제한됨)(아래 참고) |

시작 명령은 웹 페이지에서 설정할 수 있으며 이는 로컬 원격 실행에 해당하므로 모든 관리 API 요청은 다음을 통과해야 합니다.

- **로컬 출처만**: 관리 UI는 127.0.0.1에만 바인딩됩니다. 프록시의 `/devhub`도 프록시 전체도 127.0.0.1에서 온 연결만 받습니다.
- **Host 검사**: `127.0.0.1:<port>`, `localhost:<port>`, 설정된 `proxy.host`만 받습니다(DNS 리바인딩 방지).
- **교차 사이트 방어**: 브라우저가 `Sec-Fetch-Site`를 달고 있고 그 값이 `same-origin`／`none`이 아닌 비탐색 요청은 항상 거부됩니다(`Origin`이 없는 교차 사이트 GET도 막습니다). `Origin`이 있으면 Host와 같은 출처여야 합니다. 상태를 바꾸는 요청(POST／PUT／DELETE)에는 `X-Devhub: 1`과 `Content-Type: application/json`이 있어야 하며 교차 사이트의 단순 요청으로는 할 수 없습니다. curl로 호출할 때는 두 헤더를 보내세요.
- **응답 헤더**: 관리 UI의 모든 응답에 `Content-Security-Policy`(동일 출처 리소스, 동일 출처 연결, `frame-ancestors 'none'`, `<base>`／폼／`<object>` 없음), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin`이 붙습니다. 페이지는 임베드할 수 없으므로 "재시작"이나 "중지"를 실수로 누르게 속이는 공격(clickjacking)을 막습니다. 페이지는 단일 파일이므로 CSP는 인라인 script／style을 계속 허용합니다.
- **실행 주체와 세션은 레이블일 뿐입니다**: `X-Devhub-Actor`와 `X-Devhub-Session`은 표시, 감사, agent 간 claim 조정에 쓰입니다. 인가의 근거가 아니며 인가는 위의 로컬 출처와 헤더 검사에서 나옵니다.
- **허용 목록**: API가 받는 것은 설정에 있는 서비스 key와 Orca가 나열하는 worktree 경로뿐입니다. 외부 명령에는 모두 타임아웃이 있습니다.
- **경로 검증**: `cwd`, `envFile`, `prestart`의 `cwd`／`watch`, `build`의 `context`／`file`, `composeFile`은 worktree 안의 상대 경로여야 합니다. `..`, 앞의 `/`나 `\`, Windows 드라이브 문자(`C:`), NUL은 거부됩니다. 심볼릭 링크는 해석하지도 방어하지도 않습니다(설정은 소유자가 쓰는 것이고 worktree는 어차피 코드가 실행되는 디렉터리입니다). 예외는 파일을 쓰는 `worktreeInit`의 복사입니다: 대상 경로 중간의 심볼릭 링크가 worktree 밖을 가리키지 않는지 추가로 확인하고, 기존 파일을 덮어쓰지 않으며, 심볼릭 링크인 원본은 건너뜁니다. `worktreeInit.deps[].path`와 `copy` 패턴도 `..`와 절대 경로를 거부합니다. `deps[].cmd`는 `prestart`처럼 셸을 거치며 소유자의 입력입니다.
- **셸을 거치지 않는 명령**: 외부 명령(git, podman, docker, orca, glab, lsof)은 항상 인자 배열입니다. 소유자 자신의 `cmd`, `prestart`, `healthcheck.exec`만 셸을 거치며 그것이 기능 자체입니다. 컨테이너의 `createArgs`, `volumes`, `build.args`도 소유자의 입력이며(`createArgs`는 `--privileged`를 전달할 수 있음) 설정을 바꿀 수 있는 사람은 이미 명령을 실행할 수 있으므로 방어는 "누가 API를 호출할 수 있는가"에 있습니다.
- **비밀 마스킹**: `GET /api/config`／`devhub config export`와 환경 스냅샷(`devhub env`, UI, MCP `devhub_observe`의 `env`)은 이름이 비밀처럼 보이는 값(token, secret, password, api key, credential, private key, auth, dsn, jwt, cookie, bearer, salt, signing, connection string)을 `***`로 마스킹하고 다른 값 안의 URL 자격 증명을 `user:***`로 마스킹합니다(예: `postgres://app:***@db`). 감사 로그에는 필드 이름만 기록되고 프록시 로그에는 경로만 기록되며 쿼리는 기록되지 않습니다.
- **파일 권한**: 상태와 로그 디렉터리는 0700, `state.json`과 로그 파일은 0600(기존 로그 파일은 권한을 유지하며 0700 디렉터리가 보호합니다). 설정 파일, 감사 로그, claim은 0600. 로컬 CA 개인 키, ACME 계정 키, token 파일은 0600.
- **token 보호**: Cloudflare token은 인증서를 요청할 때만 읽으며 로그, UI, API 응답에 나타나지 않습니다. GitLab 조회는 `glab`의 로그인을 재사용하며 devhub는 GitLab token을 건드리지 않습니다.

### 관리 API token(선택)

기본적으로 꺼져 있으며 동작은 이전과 똑같습니다(개인 개발용 컴퓨터는 "나 자신"과 같습니다). 공유 호스트이거나 신뢰할 수 없는 프로세스가 같은 컴퓨터에서 실행될 때 켜세요.

```sh
devhub server token on           # server.requireToken: true를 기록하고 0600 admin.token을 만듭니다(설정 디렉터리 안)
devhub server token url          # 웹 로그인 URL http://127.0.0.1:4999/?token=…을 출력합니다(한 번 엽니다)
devhub server token regenerate   # 새 token으로 바꿉니다. 이전 token과 브라우저 쿠키는 즉시 무효가 됩니다
devhub server token off          # 끄고 token 파일을 삭제합니다
```

- **CLI／MCP／plugin은 자동으로 보냅니다**: CLI는 요청마다 `admin.token`을 읽어(`DEVHUB_TOKEN_FILE`로 경로 지정 가능) `X-Devhub-Token`을 보냅니다. MCP와 SessionStart hook은 같은 CLI／serverctl을 거치므로 설정이 필요 없습니다. curl로 호출할 때는 직접 헤더를 보내세요: `curl -H "X-Devhub: 1" -H "X-Devhub-Token: $(cat ~/.config/devhub/admin.token)" …`.
- **웹 페이지**: 처음에는 `?token=`을 붙여 엽니다. 서버가 그것을 `HttpOnly; SameSite=Strict` 쿠키로 교환하고(프록시 도메인을 거치면 `Secure`를 붙이고 경로를 `/devhub`로 제한하므로 같은 도메인의 다른 개발 서비스는 받지 못합니다) token이 없는 URL로 리디렉션합니다. `?token=`은 GET에서만 동작합니다.
- **token이 없거나 잘못되면** 얻는 방법을 설명하는 메시지와 함께 401을 반환합니다(`devhub server token url`). 브라우저로 페이지를 열면 같은 설명 페이지가 표시됩니다. token 없는 `GET /api/server`는 `devhub server status／start`가 devhub임을 인식할 수 있도록 최소한의 정보(`devhub: true`)를 반환합니다.
- 이것은 **추가 계층**입니다: Host／Origin／`Sec-Fetch-Site`／사용자 지정 헤더 검사는 여전히 먼저 통과해야 합니다. token은 32바이트 무작위 값이며 일정한 시간으로 비교됩니다. `server.requireToken`은 요청마다 다시 읽으므로 변경은 즉시 적용됩니다. 설정 파일이 깨져 있어도 token 파일이 남아 있으면 token이 계속 필요합니다.
- UI에는 스위치가 없습니다(켜면 UI가 곧바로 쫓겨나므로 먼저 로그인 URL이 필요합니다). 설정 패널에는 켜져 있다는 것과 token 파일의 위치만 표시됩니다.
- 트레이드오프: 쿠키는 port와 관계없이 호스트 이름(127.0.0.1)에 범위가 정해지므로 같은 호스트의 다른 port에 있는 로컬 서비스가 요청에서 이를 보게 됩니다(HttpOnly는 페이지 JS만 막습니다). 피하려면 헤더 방식(CLI)을 쓰거나 127.0.0.1의 다른 port에서 신뢰할 수 없는 서비스를 실행하지 마세요.

### 프록시 진입점 끄기(server.adminViaProxy)

기본값은 `true`입니다(`https://<host>/devhub/`를 계속 쓸 수 있게 유지). `false`로 하면(`devhub server proxy-admin off` 또는 설정 패널의 체크박스) 프록시 도메인의 `/devhub`는 항상 404를 반환하고 관리 UI는 `http://127.0.0.1:4999`에서만 사용합니다. 출처가 다르므로 같은 도메인의 XSS 구멍이 있는 개발용 웹사이트가 닿을 수 없습니다. 즉시 적용됩니다. 끄면 프록시 도메인에서 이미 열려 있는 관리 페이지는 동작하지 않으므로 대신 127.0.0.1 URL을 여세요.

### env 값 마스킹(reveal)

`GET /api/state`가 반환하는 각 서비스의 `conf`는 `env`, 컨테이너 `environment`, `build.args`의 값을 기본적으로 비밀 규칙에 따라 마스킹합니다(위의 "비밀 마스킹" 참고). `devhub service show`도 같습니다. 원래 값이 필요하면 API에 `?reveal=1`, CLI에 `--reveal`을 붙입니다. UI의 편집 폼은 열 때 reveal로 원래 값을 자동으로 가져옵니다. 저장(`POST`／`PUT /api/services`, `service add／update`)에서는 값이 `***`인 필드(또는 URL 안에 `:***@`가 있는 것)를 설명과 함께 거부합니다. 마스킹된 표시용 값을 다시 써서 실제 비밀을 덮어쓰는 것을 막기 위해서입니다. `--set`만 쓴 `service update`는 자동으로 원래 값을 기반으로 하므로 영향이 없습니다. MCP에는 설정을 보여 주는 도구가 없으므로(`devhub_env`는 항상 마스킹) agent가 MCP로 원래 값을 얻을 수 없습니다.

### 알려진 트레이드오프(미해결)

- **`server.requireToken`이 없으면** 같은 컴퓨터의 다른 프로세스나 사용자가 127.0.0.1:4999를 직접 호출해 명령을 실행할 수 있습니다. `server.adminViaProxy: false`가 없으면 프록시 도메인 아래 같은 출처의 다른 개발 서비스가 관리 API를 호출할 수 있습니다. 둘 다 선택 사항이며 기존 사용 방식을 유지하기 위해 기본적으로 꺼져 있습니다.
- **`--reveal`에는 추가 인가가 없습니다**: API를 호출할 수 있는 사람(agent의 CLI 포함)은 원래 값을 얻을 수 있습니다. 이를 막으려면 token을 켜고 agent가 token 파일을 읽지 못하게 하세요. 민감한 값은 `envFile`에 넣을 수도 있습니다(설정 파일에 들어가지 않고 환경 스냅샷에서 마스킹됨).
- **Windows의 버전 확인**: `requires`는 도구 이름(node, python 같은 고정된 목록)으로 `<도구> --version`을 실행합니다. Windows에서는 서비스의 cwd를 먼저 찾으므로 프로젝트 디렉터리에 같은 이름의 실행 파일이 있으면 그것이 실행됩니다. 프로젝트 코드는 어차피 시작 명령으로 실행되므로 따로 방어하지 않습니다.

## 상태 스냅샷과 성능

- `GET /api/state`는 백그라운드 스냅샷을 반환하며(약 2.5초마다 갱신되고 동시에 진행되는 계산은 하나뿐. 읽는 쪽이 15초 동안 없으면 일시 중지) 요청 안에서 계산하지 않습니다. `?refresh=1`은 강제 재계산이 한 번 끝나기를 기다립니다. GET이 아닌 작업의 앞뒤에는 즉시 다시 계산하므로 작업 뒤의 읽기는 항상 새 상태를 봅니다. devhub 밖에서 일어난 변경(직접 시작한 프로세스 등)은 최대 약 2.5초 늦습니다.
- 외부 점유자: 모든 port의 리스너를 한 번에 조회하며(POSIX는 `lsof -nP -iTCP -sTCP:LISTEN` 한 번, Windows는 `netstat -ano` 한 번) 결과는 3초 TTL로 공유됩니다. 중지／인수는 여전히 각 port를 그 자리에서 조회합니다.
- 프로파일링: `DEVHUB_PROFILE=1 node devhub.mjs`로 모든 외부 명령과 `computeState` 하위 단계의 시간, 그리고 50ms를 넘는 이벤트 루프 지연이 stderr에 출력됩니다(`[profile] …`).
- UI는 3초 폴링을 유지합니다(스냅샷만 읽으므로 비용이 거의 0입니다. SSE는 재연결과 프록시 버퍼링을 따로 처리해야 하며 그럴 가치가 없습니다). 탭이 숨겨진 동안에는 일시 중지하고 돌아오면 즉시 따라잡습니다.

## 디자인 시스템

UI와 소개 페이지가 공유하는 디자인 tokens는 [`src/ui/tokens.css`](../../src/ui/tokens.css)에 있고 디자인 규칙은 [`docs/design-system/devhub/MASTER.md`](../design-system/devhub/MASTER.md)에 있습니다.

## 소개 페이지 배포

소개 페이지는 [`site/index.html`](../../site/index.html)(번체 중국어)과 [`site/en/index.html`](../../site/en/index.html)(영어)입니다. 각각 완전한 정적 페이지이며 `site/site.css`, `site/site.js`, `site/img/`를 공유하고 외부 리소스도 런타임 번역도 없습니다. 언어 전환은 헤더 내비게이션의 단일 드롭다운이며(지구본 아이콘과 현재 언어 코드. 번체 중국어, English, 日本語, 한국어가 각각 자기 언어로 나열됨) 다른 언어의 같은 페이지, 같은 앵커로 연결됩니다. 일본어와 한국어 페이지(`site/ja/`, `site/ko/`)도 마찬가지로 완전한 페이지이며 변경 기록 페이지와 "agent에게 부탁하는 방법" 페이지는 네 언어 모두 생성됩니다. `<html lang>`, `canonical`, `hreflang`이 설정되어 있으며 **브라우저 언어에 따른 자동 리디렉션은 없습니다**(검색 엔진과 공유된 링크가 혼란스러워지지 않도록. 사용자가 직접 전환을 누릅니다).

- **로컬 미리 보기**: 먼저 `npm run build:site`를 실행하고(버전 레이블과 변경 기록 페이지는 빌드할 때 생성됩니다) `python3 -m http.server -d public 8000`을 실행해 <http://127.0.0.1:8000>을 엽니다(영어는 <http://127.0.0.1:8000/en/>). `site/index.html`을 직접 열면 버전 레이블에 `__VERSION__`이 표시되고 변경 기록 페이지도 없습니다.
- **공개 페이지**: <https://devhub.vantist.dev>. GitHub Pages로 게시됩니다(Settings → Pages에서 소스를 GitHub Actions로 하고 사용자 지정 도메인을 `devhub.vantist.dev`로 설정).
- **페이지 업데이트**: `site/`, `src/ui/`, `package.json`, `CHANGELOG*.md`, 빌드 스크립트에 변경이 있는 상태로 `main`에 push하면 `.github/workflows/pages.yml`이 실행됩니다(`workflow_dispatch`로 수동 실행도 가능). workflow는 먼저 `npm run build:site`를 실행합니다: `site/`를 `public/`으로 복사하고 `src/ui/tokens.css`를 `public/ui/tokens.css`로 복사하며(`site/`에는 `ui/`도 심볼릭 링크도 없음) 심볼릭 링크, `preview/`, `package.json`, `*.mjs`, `design-system`, `test`, 민감한 정보가 없는지, 그리고 두 언어의 홈페이지와 변경 기록 페이지가 있는지 확인한 뒤 업로드합니다. 헤더 왼쪽 위의 `devhub` 브랜드 옆 버전 레이블(`v0.8.0`)은 `package.json`에서 가져오고 변경 기록 페이지(`/changelog/`, `/en/changelog/`)는 `CHANGELOG.md`와 `CHANGELOG.en.md`에서 생성됩니다(`scripts/sitegen.mjs`). 그래서 릴리스에는 아래 절차의 버전 올리기와 변경 기록 항목만 있으면 되고 페이지는 자동으로 따라가며 `site/`를 편집할 필요가 없습니다. 변경 기록 항목 끝의 `(#PR 번호)`는 빌드할 때 `git log`로 커밋 링크에 대응됩니다(그래서 workflow의 checkout에는 `fetch-depth: 0`이 필요합니다. [변경 기록 작성법](#변경-기록-작성법) 참고). 같은 명령을 로컬에서 실행할 수 있으며 출력된 `public/`은 `.gitignore`에 올라 있습니다. Actions 배포에서는 GitHub가 `CNAME` 파일을 필요로 하지도 읽지도 않습니다. 도메인은 repo 설정에서 지정합니다.

## 문서 사이트

문서 사이트(<https://devhub.vantist.dev/docs/>)는 [Astro Starlight](https://starlight.astro.build/)로 만들어졌으며 소스는 [`docs-site/`](../../docs-site/)에 있습니다. 소개 사이트의 `/docs/` 아래에 있으며 언어는 소개 페이지와 같습니다(번체 중국어가 루트이고 `/docs/en/`, `/docs/ja/`, `/docs/ko/`). **내용의 사본은 하나뿐입니다: repo의 `docs/`**(번체 중국어는 `docs/*.md`, 나머지는 `docs/{en,ja,ko}/*.md`). Starlight가 이를 직접 읽으며 GitHub에서도 계속 읽을 수 있습니다. 소개 페이지의 "agent에게 부탁하는 방법" 페이지(`/agents/`)와 변경 기록(`/changelog/`)은 여전히 `scripts/sitegen.mjs`로 생성되며 소개 사이트에 남습니다. 문서 헤더는 소개 페이지와 변경 기록으로 다시 연결됩니다.

- **페이지 형식**: 모든 페이지는 `---` frontmatter로 시작하며 `title: "…"`만 담습니다(H1과 같아야 하며 테스트가 비교합니다). Starlight는 `title`을 제목과 사이드바에 쓰므로 사이트에서는 첫 줄의 내비게이션, H1, "목차:" 줄이 숨겨집니다(`docs-site/src/plugins/remark-docs.mjs`가 제거). 이것들은 GitHub 독자를 위해 소스에 남습니다.
- **링크**: 계속 `other-page.md#anchor` 상대 링크로 쓰세요. 플러그인이 빌드할 때 사이트 URL로 바꾸고 `docs/` 밖의 파일(`../src/…`, `../README.md`)로 가는 링크는 GitHub 링크로 바꿉니다. README, 소개 페이지, "agent에게 부탁하는 방법" 페이지는 문서로 사이트 URL(`https://devhub.vantist.dev/docs/…`)로 링크하며 GitHub의 파일로는 링크하지 않습니다. agent용 설치 프롬프트만 GitHub의 Markdown을 가리킵니다(agent는 HTML보다 소스를 더 쉽게 읽기 때문).
- **페이지 추가 또는 이름 변경**: 네 언어 각각에 같은 이름의 파일을 frontmatter와 함께 추가하고 `docs-site/astro.config.mjs`의 사이드바와 `docs/README.md` 및 `README*.md`의 내비게이션 표에 추가합니다. 아직 번역이 없는 언어에서는 Starlight가 영어 페이지로 대체하고 그렇다고 표시합니다.
- **스크린샷**: Markdown에서는 계속 상대 경로를 씁니다. 번체 중국어 페이지는 `docs/*.png`, 영어, 일본어, 한국어 페이지는 `docs/images/en/*.png`를 씁니다([관리 UI 다국어 지원](#관리-ui-다국어-지원)의 두 세트 스크린샷 참고). Astro가 빌드할 때 WebP로 변환합니다.
- **로컬 미리 보기**: `npm ci --prefix docs-site` 후 `npm run build:pages`를 실행하고(소개 사이트를 빌드한 뒤 문서 사이트를 `public/docs/`로 빌드하고 링크를 검사) `python3 -m http.server -d public 8000`을 실행해 <http://127.0.0.1:8000/docs/>를 엽니다. 문서만 편집할 때는 `npm run dev --prefix docs-site`(<http://localhost:4321/docs/>, 라이브 리로드)를 씁니다.
- **plugin과의 관계**: 문서 사이트의 의존성(Astro, Starlight)은 `docs-site/package.json`에만 있으며 루트 `package.json`과 plugin 런타임은 이에 전혀 의존하지 않습니다(`test/docs-site.test.mjs`가 확인). plugin 설치는 repo 전체를 가져옵니다. `docs-site/`의 소스는 약 280 KB입니다(그중 252 KB는 lockfile). `node_modules`와 빌드 출력은 버전 관리에 들어가지 않습니다.
- **배포와 검사**: `docs/`, `docs-site/`, 소개 페이지 파일에 변경이 있는 상태로 `main`에 push하면 `.github/workflows/pages.yml`이 `npm run build:site`에 이어 `npm run build:docs`를 실행하고 둘 다 배포합니다. PR의 `docs-site` 작업도 같은 빌드를 실행합니다. `docs-site/scripts/check-dist.mjs`가 출력을 검사합니다: 네 언어에 같은 페이지가 있는지, 모든 내부 링크와 앵커가 존재하는지.

## 문서 다국어 지원

소개 페이지와 문서는 번체 중국어(zh-TW. 기본이며 주된 원본), 영어(en), 일본어(ja), 한국어(ko)를 지원합니다. 문서 사이트의 빌드와 구성은 [문서 사이트](#문서-사이트)를 참고하세요. 관리 UI는 [관리 UI 다국어 지원](#관리-ui-다국어-지원)을 참고하세요.

| 내용 | 번체 중국어 | 영어 |
|---|---|---|
| 소개 페이지 | `site/index.html` | `site/en/index.html` |
| README | `README.md` | `README.en.md` |
| 일본어와 한국어 | `site/ja/index.html`, `site/ko/index.html`, `scripts/pages/agents.ja.html`, `scripts/pages/agents.ko.html`, `CHANGELOG.ja.md`, `CHANGELOG.ko.md`, `README.ja.md`, `README.ko.md`(문서 링크는 각 언어의 문서 사이트 `/docs/ja/`와 `/docs/ko/`로 갑니다. 변경 기록과 "agent에게 부탁하는 방법" 페이지는 모든 언어에 있습니다) | 같음. 영어 버전이 번역의 원본입니다 |
| "agent에게 부탁하는 방법" 페이지 | `scripts/pages/agents.zh.html` | `scripts/pages/agents.en.html` |
| 문서 | `docs/*.md` | `docs/en/*.md`(같은 파일 이름. 일본어 `docs/ja/*.md`와 한국어 `docs/ko/*.md`도 같은 이름이며 영어에서 번역하고 링크는 각 언어의 문서 사이트로 갑니다) |
| 변경 기록 | `CHANGELOG.md` | `CHANGELOG.en.md`(버전 제목과 항목 수가 같음. 번체 중국어가 기준이며 `CHANGELOG.ja.md`와 `CHANGELOG.ko.md`도 일치해야 함) |

**중국어를 바꾸면 나머지 세 언어도 업데이트하세요.** `docs/*.md`를 추가, 이름 변경, 삭제할 때는 `docs/en/`, `docs/ja/`, `docs/ko/`의 같은 이름 파일도 함께 처리하세요(네 언어의 페이지는 같아야 합니다). 소개 페이지의 섹션(`id`)을 추가하거나 조정할 때는 두 언어 모두 바꾸세요. 영어는 자연스럽고 기술적으로 정확해야 하며 직역하지 않습니다. 코드, 명령, 설정 필드, 파일 이름은 번역하지 않고 관리 UI의 버튼 이름은 영어 문서에서 영어로 옮깁니다.

**번역 절차**: 먼저 번체 중국어(주된 원본)를 바꿈 → 영어를 업데이트 → 영어에서 일본어와 한국어를 번역(기술 용어, 명령, 코드는 원문 그대로. 버튼 이름은 각 언어 관리 UI의 문자열을 사용. `src/ui/i18n/<code>.mjs` 참고) → frontmatter `title`을 추가하고 제목 링크의 앵커를 고침 → 로컬에서 `npm run build:pages`로 확인한 뒤 `node --test test/`를 실행. 스크린샷은 다시 찍지 않습니다: 번체 중국어 페이지는 번체 중국어 스크린샷을, 영어, 일본어, 한국어 페이지는 영어 스크린샷을 공유합니다.

- **용어**: 번체 중국어는 대만 표현을 쓰며 고정 번역은 [용어집](glossary.md)에 있습니다. 새 용어는 문서를 쓰기 전에 용어집에 먼저 추가하세요.
- **언어 전환**: 문서 사이트에는 헤더에 언어 메뉴가 있으므로 페이지 안의 링크가 필요 없습니다. 소스의 첫 줄(GitHub 독자용)은 끝에 다른 언어로 가는 링크가 있습니다. 영어 문서의 첫 줄은 `[← Back to README](../../README.en.md)｜[Docs index](README.md)｜[繁體中文](../<파일 이름>)`입니다.
- **앵커**: 제목은 언어마다 다르므로 한 언어의 문서 안 링크는 그 언어 문서의 앵커를 가리켜야 하며 중국어 앵커를 그대로 쓰면 안 됩니다.
- **검사**: `test/i18n.test.mjs`는 모든 `docs/*.md`에 `docs/en/`의 대응 파일이 있는지(반대도 마찬가지), 두 언어의 내비게이션 표가 같은 행을 같은 순서로 가졌는지, 소개 페이지의 섹션 `id`와 링크 수가 두 언어에서 일치하는지, 언어 전환 링크가 있는지 확인합니다. `test/changelog.test.mjs`는 사이트를 빌드해 네 언어 모두에 모든 페이지가 있는지, 각 페이지의 언어 메뉴가 나머지 세 언어의 같은 페이지를 가리키는지, 빌드 결과에 깨진 링크나 다른 언어로 빠지는 링크가 없는지 확인합니다. `test/docs-links.test.mjs`는 모든 언어 문서의 링크와 앵커도 확인합니다(README와 소개 페이지가 문서를 가리키는 사이트 URL 포함). `test/docs-site.test.mjs`는 네 언어에 모든 페이지가 있는지, 각 frontmatter title이 H1과 같은지, 사이드바가 모든 페이지를 포함하는지 확인합니다. 그런 다음 CI의 `docs-site` 작업이 빌드 결과의 내부 링크를 확인합니다. 번역이 빠지면 테스트가 실패합니다.

## 관리 UI 다국어 지원

관리 UI(`src/ui/index.html`)는 번체 중국어(`zh-TW`, 기준 로케일), 영어(`en`), 일본어(`ja`), 한국어(`ko`)를 지원합니다.

- **문자열**: 모두 `src/ui/i18n/<code>.mjs`에 있습니다(평평한 `export default` 객체. `{name}`은 매개변수, `xxx.one`은 영어 단수형). 코드는 `t('key', { params })`(`src/ui/i18n.mjs`)를 호출하고 정적 HTML은 `data-i18n="key"`와 `data-i18n-attr="속성:key,…"`를 씁니다. `src/ui/stackstate.mjs`, `src/ui/headerstate.mjs`, `src/ui/notify.mjs`도 `t()`를 거칩니다. 테스트는 기본적으로 `zh-TW`로 실행되므로 단언은 중국어로 유지됩니다.
- **문자열 추가나 변경**: 먼저 `zh-TW.mjs`를 편집하고 나머지 세 로케일을 편집합니다. 일본어와 한국어는 자연스러운 화면 문구를 쓰며 직역하지 않습니다. 용어는 `src/ui/i18n/GLOSSARY.md`로 고정되어 있습니다. 숫자와 날짜는 직접 조립한 문자열이 아니라 `Intl`(`num()`, `Intl.DateTimeFormat`)을 거칩니다. port, 버전 같은 식별 값은 서식을 적용하면 안 됩니다.
- **언어 선택**: 기본값은 `navigator.languages`를 따릅니다(모든 중국어는 `zh-TW`로, 인식할 수 없는 것은 `en`으로 대체). 선택은 `localStorage`의 `devhub.lang`에 저장됩니다. 전환하면 페이지가 다시 그려지고 `<html lang>`이 설정됩니다.
- **화면 모드(시스템／라이트／다크)**: 로직은 `src/ui/theme.mjs`(선택지, `localStorage`의 `devhub.theme` 읽기·쓰기, `<html data-theme>` 적용)에 있고 버튼과 메뉴는 헤더에 있습니다. "시스템"은 `data-theme`을 설정하지 않고 `tokens.css`의 `prefers-color-scheme`에 맡기므로 운영체제가 바뀌면 즉시 따라갑니다. 라이트나 다크를 고를 때만 `data-theme`을 기록합니다(`tokens.css`에는 같은 이름의 token이 두 벌 있습니다). `index.html`의 `<head>`에는 스타일시트보다 앞서 같은 키를 읽는 작은 인라인 스크립트가 있어 로드할 때 잘못된 테마가 잠깐 보이는 것을 막습니다. 키나 규칙을 바꾸면 두 곳을 함께 고치세요(`test/theme.test.mjs`가 검사합니다). 새 컴포넌트는 의미 token만 쓰고 색을 직접 쓰지 않습니다. Log 독은 항상 어두운 터미널 모양이며 `#drawer` 안에서 의미 색을 덮어씁니다.
- **서버 메시지**: `HttpError`의 `message`는 번체 중국어로 유지됩니다(CLI, MCP, API, agent가 모두 이를 읽음). 사용자에게 보이는 흔한 오류는 `{ code, params }`도 가지며(`HttpError(status, message, { code: 'svcNotFound', params: { key } })`) UI는 `err.<code>`로 이를 번역합니다. 대응하는 키가 없으면 원래 메시지가 표시됩니다. `code`가 있는 오류를 추가할 때는 네 로케일 모두에 `err.<code>`를 추가하고 `zh-TW`의 문장을 `message`와 똑같이 하세요.
- **검사**: `test/i18n-ui.test.mjs`는 네 로케일의 키와 `{매개변수}`가 같을 것, 코드에서 쓰는 키가 모두 존재할 것, UI 코드(주석 제외)에 하드코딩된 중국어가 없을 것(예외는 그 파일의 `ALLOW`에 있음), `HttpError`의 `code`마다 번역이 있을 것을 요구합니다.
- **스크린샷은 두 세트**: 두 세트뿐이며 일본어나 한국어용은 따로 만들지 않습니다.
  - 번체 중국어 UI 이미지: `docs/*.png`와 `site/img/*.png`(경로는 그대로). `README.md`, `docs/*.md`, 중국어 소개 페이지용입니다.
  - 영어 UI 이미지(UI 언어를 `en`으로 전환한 것): `docs/images/en/*.png`와 `site/img/en/*.png`. `README.en.md`, `README.ja.md`, `README.ko.md`, `docs/en/*.md`, 영어·일본어·한국어 소개 페이지가 공유합니다. 일본어와 한국어 페이지의 `alt` 텍스트는 여전히 각 언어로 씁니다.
  - 두 세트 모두 같은 데모 데이터, 화면, 상태, 라이트／다크 테마, 크기를 씁니다(소개 페이지 이미지의 `width`/`height` 속성은 파일과 일치해야 합니다). 데모 데이터는 중립적인 이름(`acme-shop`, `Shop DB`)을 쓰며 실제 프로젝트 이름, 사용자 경로, 도메인은 절대 쓰지 않습니다.
  - 프록시 설명 페이지(`no-route.png`, `proxy-error.png`)는 서버가 브라우저 언어에 따라 네 언어로 렌더링합니다. 그 스크린샷은 여전히 중국어와 영어 세트에서만 찍습니다(`src/server/proxypages.mjs`의 페이지나 `Accept-Language` 헤더와 함께 렌더링한 뒤 캡처).
  - **다시 찍기**: UI가 눈에 띄게 바뀌면 두 세트를 모두 다시 찍습니다. 일회용 설정(`DEVHUB_CONFIG`, `DEVHUB_STATE_DIR`, `DEVHUB_PORT`, `DEVHUB_PROXY=off`)으로 별도의 devhub를 시작하고 컨테이너에는 `test/testdata/fakepodman.mjs`와 가짜 `orca`/`npm`을 씁니다. `localStorage`의 `devhub.lang`을 `zh-TW` 또는 `en`으로 설정해 UI 언어를 전환하고 브라우저 자동화로 원본 이미지 크기로 캡처하며 대화상자는 그 아래쪽 가장자리에서 자릅니다. 그런 다음 `node --test test/i18n.test.mjs`를 실행합니다.
  - **검사**: `test/i18n.test.mjs`는 모든 번체 중국어 스크린샷에 영어 버전이 있는지, 영어·일본어·한국어 페이지와 README가 중국어 스크린샷을 절대 참조하지 않는지, 중국어 페이지가 영어 스크린샷을 절대 참조하지 않는지 확인합니다. 새 스크린샷은 두 세트에 함께 추가하세요.

## 릴리스와 버전 관리

plugin 사용자의 자동 업데이트와 수동 업데이트는 모두 plugin의 **`version` 문자열**로 새 버전이 있는지 판단하며 버전이 바뀌지 않았다면 업데이트하지 않습니다(확인됨: 버전을 올리지 않고 내용만 바꾸면 `claude plugin update`가 already at the latest version이라고 보고합니다). 그래서 사용자에게 전달하려는 변경(코드, skill, 명령, hook)에는 버전을 올려야 합니다.

1. `package.json`, 루트의 `plugin.json`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `.antigravity-plugin/plugin.json`, `orca-plugin.json`, `packages/installer/package.json`(npm 설치 도구)의 `version`을 함께 바꿉니다. 테스트(`test/plugin.test.mjs`, `test/installer.test.mjs`)가 일곱 개의 일치를 확인합니다.
2. `.claude-plugin/marketplace.json`의 plugin 항목에는 `version`을 쓰지 않습니다. `plugin.json`과 어긋나 서로 덮어쓰는 것을 막기 위해서입니다.
3. 원격 버전 확인(`src/cli/pluginupdate.mjs`)은 `main`의 `.claude-plugin/plugin.json`과 `package.json`을 기준으로 합니다(`raw.githubusercontent.com`에서 `fetch`로 읽고 실패하면 git shallow fetch로 대체). 따라서 `main`의 `version`은 릴리스된 버전과 같아야 합니다: 릴리스할 준비가 되었을 때만 올리세요. 올릴 때는 `CHANGELOG.md`와 `CHANGELOG.en.md`에도 항목을 추가합니다. `main`에 push되면 사용자에게 알림이 갑니다.
4. 릴리스: `main`에 병합한 뒤 수동으로 태그를 만들 필요는 없습니다. `main`에 push했을 때 `test` workflow가 세 플랫폼 모두에서 초록색이고 `package.json`의 버전에 아직 `v<버전>` 태그가 없으면 `.github/workflows/release.yml`(`workflow_run`으로 실행)이 일곱 버전이 일치하는지, `CHANGELOG.md`에 그 버전의 섹션이 있는지, `npm test`가 통과하는지 확인한 뒤 같은 workflow 안에서 태그와 GitHub Release를 만듭니다(설명은 `CHANGELOG.md`의 그 버전 섹션에서 가져옵니다. `GITHUB_TOKEN`으로 만든 태그는 다른 workflow를 실행하지 않으므로 둘로 나눌 수 없습니다). 그 버전에 이미 태그가 있거나 그 커밋이 `site/`만 건드렸다면 건너뜁니다. `contents: write`는 마지막 publish 작업에만 부여됩니다. 검사가 실패하면(테스트 실패, 버전 불일치, CHANGELOG 섹션 없음) 아무것도 게시되지 않습니다. 고친 뒤 `test`를 다시 실행하세요. 수동으로 태그 `vX.Y.Z`를 push해도 같은 검사를 거칩니다. Claude Code는 태그를 요구하지 않으며 태그는 고정(`vantist/DevHub#v0.7.0`)과 Release 기록에만 쓰입니다.
   - **npm 설치 도구**: Release를 만든 뒤 같은 workflow의 `npm` job이 npm Trusted Publishing(OIDC, `id-token: write`)으로 `packages/installer`를 `@vantist/devhub`로 배포하며 provenance가 자동으로 붙습니다. 장기 `NPM_TOKEN`은 쓰지 않습니다. repo 변수 `NPM_PUBLISH`가 `true`가 아니면 job 전체를 건너뜁니다. job에 `continue-on-error`가 설정되어 있어 npm이 실패해도 태그와 Release에는 영향이 없고, 고친 뒤 이 job을 다시 실행하면 됩니다. 해당 버전이 이미 npm에 있으면 건너뛰므로 다시 실행해도 안전합니다.
   - **npm 배포 켜기(소유자가 한 번만 하는 설정)**: ① npm에서 `vantist` 계정이 `@vantist` scope를 소유하도록 만들거나 확인하고 2FA를 켭니다. ② trusted publisher는 이미 있는 패키지에만 설정할 수 있으므로 `packages/installer`에서 `npm publish --access public`을 한 번 직접 실행합니다(2FA 인증). ③ 패키지 설정 → Trusted Publisher → GitHub Actions: Organization or user `vantist`, Repository `DevHub`, Workflow filename `release.yml`, Environment는 비워 둡니다. ④ 같은 페이지에서 Publishing access를 "Require two-factor authentication and disallow tokens"로 바꿉니다. ⑤ GitHub repo → Settings → Secrets and variables → Actions → Variables에 `NPM_PUBLISH` = `true`를 추가합니다.
5. 사용자 쪽 업데이트 방식은 [자동 업데이트](agents.md#자동-업데이트)를 참고하세요.

### 변경 기록 작성법

`CHANGELOG*.md`의 독자는 **사용자**이며 개발자가 아닙니다.

- **사용자 중심**: 각 항목은 무엇이 추가·개선·수정되었는지, 사용자에게 어떤 영향이 있는지, 사용자가 해야 할 일(devhub 서버를 재시작해야 하는가? agent 세션을 다시 열어야 하는가? 설정이 변환되는가? 동작이 바뀌었는가?)을 쉬운 말로 설명합니다. **구현 세부 사항은 쓰지 않습니다**: 파일, 함수, 모듈 이름, `coreVersion`／`schemaVersion`, 내부 데이터 구조, 테스트 작성 방식은 넣지 않습니다. 사용자가 실제로 쓰는 명령, 설정 필드, 문서 링크는 남겨도 됩니다.
- **버전 제목에는 릴리스 날짜가 붙습니다**: `## 0.14.1 — 2026-12-01`(네 언어에서 같고 최신순). 날짜는 태그를 push하는 날입니다. PR 단계에서는 예정일을 넣고 **태그를 만들기 전에 확인**하여 다르면 고치세요. 예전 형식(날짜 없음)과 Keep a Changelog의 `## [0.14.1] - 2026-12-01`도 계속 파싱됩니다.
- **업그레이드 안내**: 각 버전 맨 앞에 한 문단으로 굵게 "**devhub 서버를 재시작해야 합니다**" 또는 "**재시작은 필요 없습니다**"를 씁니다(`src/cli/pluginupdate.mjs`와 관리 UI는 굵은 `requires restarting`을 찾습니다. 번체 중국어는 `需要重啟`, 일본어는 `…再起動が必要`, 한국어는 `…재시작해야 합니다`). 코어 변경은 `coreVersion`을 올려야 하지만 변경 기록에는 "재시작 필요"라고만 쓰고 버전 번호는 쓰지 않습니다.
- **모든 항목에 출처를 붙이고 PR 번호로 씁니다**: 항목은 굵은 제목(관리 UI와 CLI의 요약이 이것을 씁니다)으로 시작하고 끝에 `(#PR 번호)`를 붙입니다. 예: `- **X 추가**: 설명. (#30)`. squash 병합 뒤의 커밋 해시는 PR이 병합되기 전에는 알 수 없으므로 해시를 직접 쓰지 마세요: 사이트 빌드(`scripts/build-site.mjs`)가 커밋 제목 끝의 `(#N)`을 `git log`로 대조해 `` ([`abc1234`](commit link)) ``로 바꿉니다. 관리 UI와 CLI에는 git이 없으므로 PR 페이지로 연결합니다. 커밋을 찾을 수 없으면(PR이 아직 병합되지 않았거나 shallow clone) 사이트도 PR 페이지로 대체합니다. 따라서 PR 제목(squash 후의 커밋 제목)에는 GitHub가 붙이는 `(#N)`이 남아 있어야 합니다. 릴리스된 버전의 항목은 이미 명시적인 커밋 링크를 쓰므로 바꿀 필요가 없습니다.
- **DevHub repo 링크만 허용됩니다**: 관리 UI가 변경 내용을 표시할 때 받는 것은 `github.com/vantist/DevHub`의 커밋, PR, Release, 파일 링크뿐이며 그 외 URL은 일반 텍스트로 표시됩니다.
- **네 언어를 동기화하세요**: `CHANGELOG.md`를 바꾼 뒤 `CHANGELOG.en.md`, `CHANGELOG.ja.md`, `CHANGELOG.ko.md`를 업데이트합니다(버전 제목, 날짜, 항목 수가 같아야 함. `(#N)`과 링크는 그대로 복사하고 번역하지 않음). `test/changelog.test.mjs`가 제목의 날짜, 모든 항목에 출처가 있는지, `coreVersion`이 나타나지 않는지 확인합니다.

### 릴리스 전 호환성과 마이그레이션 체크리스트

업데이트에 devhub 서버 재시작이 필요한지는 `package.json`의 `devhub` 필드로 선언됩니다: `coreVersion`(정수), `coreHash`(코어 파일 내용의 해시), `configSchema`와 `stateSchema`(`services.json`과 `state.json`의 형식 버전). **코어 파일**은 `devhub.mjs`에서 `import`로 닿을 수 있는 `.mjs` 파일입니다(`node scripts/core-hash.mjs`가 나열합니다). UI(`src/ui/`), CLI, MCP, hook, skill은 코어가 아닙니다.

1. **코어 파일을 바꿨을 때**: `node scripts/core-hash.mjs --bump`를 실행합니다(`coreVersion`이 +1되고 `coreHash`가 갱신됨). `test/release.test.mjs`가 해시를 비교하며 잊으면 실패합니다. UI, CLI, 문서만 바꿨다면 올릴 필요가 없고 사용자는 업데이트 후 재시작할 필요가 없습니다.
2. **설정이나 상태 파일의 형식을 바꿨을 때**(필드 추가, 이름 변경, 이동): `src/server/migrate.mjs`에 마이그레이션을 추가하고 `CONFIG_SCHEMA`／`STATE_SCHEMA`를 올린 다음 `--bump`를 실행합니다(`configSchema`와 `stateSchema`도 기록되며 업데이트 알림이 "설정이 자동으로 변환됩니다"라고 말하는 데 씁니다). 마이그레이션은 멱등이어야 하며 입력을 변경해서는 안 됩니다. 예전 형식의 fixture는 `test/fixtures/legacy/`에 두며 `test/migrate.test.mjs`가 각각 로드되는지, 멱등인지, 변환 전후의 동작이 같은지 확인합니다.
3. **하위 호환**: 서버는 예전 형식을 로드할 때 `<파일 이름>.bak-<시각>`으로 백업한 뒤 자동으로 변환합니다. 자신보다 새로운 형식을 만나면 시작을 거부하고 아무것도 쓰지 않으며 업그레이드하라고 안내합니다. 마이그레이션 밖에서 임시방편으로 예전 필드를 처리하지 마세요(`readyCmd`와 `rewriteHeaders`는 이미 마이그레이션에 들어 있습니다).
4. **관리 API**: 필드나 새 API를 추가하는 데는 프로토콜 버전을 올릴 필요가 없지만, 새 CLI가 예전 서버의 새 API를 호출할 때는 명확한 메시지를 받아야 합니다(중앙에서 처리: 404 "API를 찾을 수 없음" → `devhub server restart` 실행). `API_VERSION`(`src/shared/release.mjs`)을 올리는 것은 API를 제거하거나 기존 API의 의미를 바꿀 때뿐이며 예전 CLI를 계속 받을지는 `MIN_CLI_API`로 정합니다(예전 CLI는 업그레이드 안내와 함께 426을 받습니다).
5. **검증**: `node --test test/`(`test/update-flow.test.mjs` 포함. 두 개의 plugin 버전 디렉터리를 흉내 내어 UI만 바뀐 경우 재시작하지 않는지, 코어가 바뀐 경우에만 재시작을 안내하며 관리 중인 프로세스는 pid를 유지하는지, 예전 형식이 자동으로 변환되는지, 더 새로운 형식이 거부되는지 확인합니다). Windows 동작을 바꿨다면 [windows-acceptance.md](windows-acceptance.md)의 수동 인수도 실행하세요.
6. 위와 같이 [변경 기록 작성법](#변경-기록-작성법)에 따라 버전과 네 개의 변경 기록 `CHANGELOG.md` / `CHANGELOG.en.md` / `CHANGELOG.ja.md` / `CHANGELOG.ko.md`를 올립니다(버전 제목, 날짜, 항목 수가 같아야 하며 `test/changelog.test.mjs`가 강제합니다). 이번 업데이트가 "재시작이 필요한지"와 "설정을 변환하는지"를 변경 기록에 적으세요.
