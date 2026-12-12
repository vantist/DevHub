---
title: "설정 레퍼런스"
---

[← README로 돌아가기](../../README.ko.md)｜[문서 목차](README.md)｜[繁體中文](../configuration.md)｜[English](../en/configuration.md)

# 설정 레퍼런스

설정 파일의 위치와 처음 만드는 방법은 [getting-started.md](getting-started.md#설정-파일-위치)를 참고하세요. 전체 예시는 repo 루트의 `config/services.example.json`에 있습니다.

목차: [형식](#형식)・[필드 레퍼런스](#필드-레퍼런스)・[prestart](#prestart)・[정시 재시작](#정시-재시작)・[worktree 초기화](#worktree-초기화)・[스택](#스택)・[의존성과 상태 점검](#의존성과-상태-점검)・[컨테이너 서비스](#컨테이너-서비스)・[proxy.rules](#proxyrules)・[환경 변수](#환경-변수)・[설정 파일 형식 버전](#설정-파일-형식-버전)

## 형식

```jsonc
{
  "stackTimeoutSec": 120,              // 스택을 시작할 때 각 멤버의 port가 준비될 때까지 기다리는 초
  "stackConcurrency": 4,               // 선택: 스택이나 프로젝트가 동시에 시작／재시작／중지하는 서비스의 최대 수(기본 4. 0 또는 미설정 = 기본값, 1 = 하나씩)
  "server": { "autoStart": false },    // 선택: agent 세션이 시작될 때 devhub를 자동으로 시작(기본 false). agents.md 참고. requireToken과 adminViaProxy도 있습니다. 아래 표 참고
  "repos": { "my-app": "~/code/my-app" },  // 선택: repo 목록(이름 → 메인 checkout 경로). worktree는 git으로 가져오며 에이전트 호출 시에도 자동 발견
  "proxy": {
    "host": "dev.example.com",         // 개발용 도메인. 빈 문자열 = 프록시 비활성화
    "domains": [],                     // 선택: 다른 도메인(각자 인증서를 가지며 그 host를 선언한 서비스만 제공). https-proxy.md 참고
    "cfEnvFile": "~/.config/devhub/cf.env",   // CLOUDFLARE_API_TOKEN이 들어 있는 파일
    "certDir": "~/.config/devhub/certs",      // 인증서와 ACME 계정 키의 디렉터리
    "rules": []                        // 특별 규칙. 아래 참고
  },
  "tls": {                             // 선택. 블록 전체를 생략 = Let's Encrypt + Cloudflare
    "mode": "letsencrypt",             // "letsencrypt"(기본) | "local-ca"(로컬 자체 서명 CA. 도메인도 token도 필요 없음) | "custom"(직접 준비한 certFile／keyFile)
    "certFile": "~/certs/dev.crt", "keyFile": "~/certs/dev.key",  // mode가 custom일 때만 필요
    "dnsProvider": "cloudflare",       // "cloudflare"(기본) 또는 "duckdns"
    "duckdnsEnvFile": "~/.config/devhub/duckdns.env",  // duckdns: DUCKDNS_TOKEN이 들어 있는 파일
    "duckdnsSetIp": true,              // duckdns: 기본 true(없으면 true) = 연결 테스트와 요청 때 A 레코드가 127.0.0.1이 아니면 devhub가 설정. 이 서브도메인을 다른 용도로 쓸 때만 false
    "txtResolvers": { "doh": ["https://cloudflare-dns.com/dns-query", "https://dns.google/resolve"], "udp": ["1.1.1.1", "8.8.8.8"] }  // duckdns: 전파 확인용 리졸버(선택. 기본값은 위와 같음)
  },
  "services": {
    "myApi": {
      "path": "/myapp-api", "port": 5001, "stripPrefix": true,   // 프록시 경로
      "role": "backend",               // 표시용 역할 접미사
      "repo": "my-project",            // repo 이름(repos의 이름, 자동 발견한 폴더 이름, 또는 Orca의 displayName)
      "cwd": "src/Api",                // worktree 안의 하위 디렉터리
      "cmd": "dotnet run --launch-profile Api",   // /bin/sh -c로 실행(Windows에서는 cmd.exe /d /s /c)
      "env": { "PORT": "5001" }        // 선택, 환경 변수
    }
  },
  "stacks": { "My App": ["myApi", "myWeb"], "All": ["@My App", "@Other"] }
}
```

## 필드 레퍼런스

| 필드 | 설명 |
|---|---|
| `stackTimeoutSec` | 기본 120. 스택 시작과 컨테이너 준비를 기다리는 타임아웃(초) |
| `stackConcurrency` | 선택. 양의 정수, 기본 4(미설정 또는 `0` = 기본값). 스택이나 프로젝트의 "모두 시작／재시작／중지"가 동시에 다루는 서비스의 상한으로, 큰 스택이 컴퓨터에 과부하를 주지 않게 합니다. 예전처럼 하나씩 하려면 `1`을 설정하세요. 이 필드가 없는 예전 설정 파일도 계속 동작합니다 |
| `server.envPassthrough` | 선택, 문자열 배열. 기본적으로 devhub는 agent 세션의 환경 변수(`ORCA_*`, `CLAUDE_*`, `*_TOKEN` 등)를 서버, 서비스, 외부 명령에 전달하지 않습니다. 여기에 나열한 이름은 예외로 통과시킵니다. [agents.md](agents.md#환경-변수-정리) 참고 |
| `server.autoStart` | 선택, 기본 `false`. `true` = devhub가 실행 중이 아닐 때 Claude Code의 SessionStart hook이 자동으로 시작합니다. `devhub server autostart on\|off` 또는 UI의 "설정"으로 전환합니다. [agents.md](agents.md#서버-시작과-자동-시작) 참고 |
| `server.restoreOnBoot` | 선택, 기본 `false`. `true` = devhub 서버가 시작될 때 직접 중지하지 않았는데 프로세스가 사라진 서비스를 복원합니다(재부팅이든 프로세스 종료든. 이름은 이전 버전 그대로). `devhub server restore on\|off` 또는 UI의 "설정"으로 전환합니다. [usage.md](usage.md#시작-시-서비스-복원) 참고 |
| `server.requireToken` | 선택, 기본 `false`(이전과 같은 동작). `true` = 관리 API에 token이 필요합니다. CLI／MCP는 자동으로 `admin.token`을 읽어 `X-Devhub-Token`을 보내고, 웹은 `devhub server token url`의 URL로 로그인해 쿠키로 교환합니다. `devhub server token on\|off\|regenerate\|url`로 관리합니다. [development.md](development.md#관리-api-token선택) 참고 |
| `server.adminViaProxy` | 선택, 기본 `true`. `false` = 프록시 도메인의 `/devhub/`는 404를 반환하고 관리 UI는 `http://127.0.0.1:4999`에서만 사용합니다. `devhub server proxy-admin on\|off` 또는 설정 패널로 전환합니다 |
| `repos` | 선택. 이름과 메인 checkout 경로의 대응. `devhub repo add`/`remove` 또는 관리 화면의 “repo 목록”으로 관리합니다. [getting-started.md](getting-started.md#repo-목록과-worktree-소스) 참고 |
| `containerEngine` | 선택. `podman`(기본) 또는 `docker`. [containers.md](containers.md) 참고 |
| `services.<key>` | key는 서비스 식별자이며 고유해야 합니다. `path`와 `port`가 있는 서비스만 프록시 경로가 됩니다 |
| `path` | 경로 접두사. `/`로 시작해야 합니다. `/x`와 `/x/*` 모두에 대소문자 구분 없이 일치합니다. `/devhub`는 쓸 수 없습니다(관리 UI용으로 예약) |
| `port` | 서비스가 실제로 대기하는 port(1–65535). 다른 서비스와 겹칠 수 없습니다 |
| `stopTimeoutSec` | 중지 기한(초. 기본 10, 1–300): SIGTERM 뒤 프로세스 그룹 전체가 종료되고 port가 해제될 때까지 기다리며, 시간이 지나면 모든 것에 SIGKILL을 보냅니다. 중지하는 동안 "강제 중지"를 누르면 바로 SIGKILL을 보냅니다. Windows 동작은 [windows.md](windows.md#정상-종료의-한계) 참고 |
| `stripPrefix` | `true`: 전달하기 전에 `path`를 제거(순수 API 백엔드용). `false`: 접두사를 유지(서비스 자체가 기본 경로를 지원하는 경우. 예: 프런트엔드 개발 서버의 `PUBLIC_URL`). 접두사를 제거할 때 브라우저에서 끝 슬래시 없이 `path`를 열면 302로 슬래시를 붙입니다. [HTTPS 리버스 프록시](https-proxy.md) 참고 |
| `host` | 선택. 서브도메인. `api`는 `api.<proxy.host>`로 확장되며 전체 이름도 받습니다. 그 호스트 이름에서만 적용되고 `path`를 `/`로 하면 모든 경로가 대상입니다. 인증서가 서브도메인을 포함해야 합니다. [https-proxy.md](https-proxy.md#고급-라우팅) 참고. `proxy.domains`에 있는 도메인만 자체 인증서를 가지며 다른 서비스와 분리됩니다 |
| `listen` | 선택, 1024–65535. devhub가 `127.0.0.1:<listen>`에 추가 HTTPS listener를 열며 이 서비스는 그 port에서만 동작합니다(443에서는 동작하지 않음). 같은 `listen`의 서비스는 listener를 함께 쓰며 `path`로 나뉘고, 단독 `/`를 `path`로 쓸 수 있습니다. devhub 자신의 port는 쓸 수 없습니다. `port`와 같으면 `upstreamHost: "::1"`이 필요합니다. [추가 listener](https-proxy.md#추가-listener) 참고 |
| `upstreamHost` | 선택. 프록시가 전달할 로컬 주소: `127.0.0.1`(기본), `::1`, `localhost`. 그 밖의 값은 거부됩니다. 백엔드가 `[::1]`에만 바인딩하면 `"::1"`로 설정합니다. [업스트림 주소](https-proxy.md#업스트림-주소) 참고 |
| `rewritePrefix` | 선택. 전달하기 전에 `path`를 이 접두사로 바꿉니다(`/a/x` → `/v2/x`). `stripPrefix: true`와 함께 쓸 수 없습니다 |
| `requestHeaders`／`responseHeaders` | 선택. `{ "name": "value" }`. 값이 `null`이면 그 헤더를 제거합니다. `responseHeaders`의 값은 `[{ "from": "…", "to": "…" }]`일 수도 있으며 이는 부분 문자열 교체입니다(예: CSP의 일부만 바꿀 때). 예전 `rewriteHeaders` 필드는 읽을 때 `responseHeaders`에 병합되며 UI에서 저장하면 새 필드만 남습니다 |
| `changeOrigin` | 선택. `true`: 업스트림의 `Host`를 `127.0.0.1:<port>`로 바꿉니다(기본적으로는 원래 Host가 유지됨) |
| `xForwarded` | 선택. `false`: `X-Forwarded-*`를 보내지 않습니다(기본적으로는 보내며 덮어씀) |
| `timeout` | 선택, 초(1–3600). 업스트림이 이보다 오래 유휴 상태이면 504로 응답합니다. 설정하지 않으면 타임아웃이 없습니다 |
| `repo` / `cwd` / `cmd` | 시작 방법. 서비스의 실제 작업 디렉터리 = 선택된 worktree 경로 + `cwd`(`..`를 포함할 수 없음). `repo`나 `cmd`가 없는 행은 "설정되지 않음"으로 표시됩니다 |
| `env` | 선택. 추가 환경 변수(`envFile`보다 우선). devhub는 자식 프로세스의 `PATH`에 `~/.local/bin`을 추가합니다 |
| `envFile` | 선택(프로세스 서비스). worktree 기준 상대 `.env` 형식 파일. [재현 가능한 실행 환경](#재현-가능한-실행-환경) 참고 |
| `requires` | 선택(프로세스 서비스). `{ "node": ">=22" }` 같은 도구 버전 요구 사항으로 시작 전에 확인합니다. [재현 가능한 실행 환경](#재현-가능한-실행-환경) 참고 |
| `role` / `label` | `role`은 표시용 접미사(`my-project · backend` 등)이고 `label`은 표시 이름 전체를 덮어씁니다 |
| `remote` | 선택. 프로젝트가 Orca에 없을 때 GitLab 이름을 조회하는 소스(`git.example.com/group/project` 등) |
| `prestart` | 시작 전 단계. 아래 참고 |
| `restartAt` | 선택(프로세스, 컨테이너, compose). 서비스를 매일 재시작할 시각 목록(`["04:00", "13:30"]` 등. 서버 로컬 시간, 24시간제). [정시 재시작](#정시-재시작) 참고 |
| `worktreeInit` | 선택. 최상위: 프로젝트 이름 → `{ copy, deps, run }`(프로젝트 단위). 서비스 안: `{ copy, deps, run }`(서비스 단위, 프로세스 서비스만). 새 worktree에서 서비스를 처음 시작할 때 git이 무시하는 설정 파일을 복사하고 `node_modules` 같은 의존성을 처리합니다. 두 단계는 병합됩니다. [worktree 초기화](#worktree-초기화) 참고 |
| `dependsOn` | 선택. 이 서비스가 의존하는 서비스로, 시작하기 전에 그 조건을 충족해야 합니다. [의존성과 상태 점검](#의존성과-상태-점검) 참고 |
| `healthcheck` | 선택(프로세스와 컨테이너 서비스). 준비 상태와 지속적인 상태 점검. 없으면 port만 확인합니다(컨테이너는 이미지의 상태도). [준비 상태 모델](#준비-상태-모델) 참고 |
| `kind` | `process`(기본), `container`, `compose`. 아래 참고 |
| `proxy.host` | 개발용 도메인. 비우면 프록시를 비활성화하며 관리 UI는 계속 동작합니다 |
| `proxy.domains` | 선택, 도메인 목록. `proxy.host` 외의 추가 도메인으로, 각자 인증서를 가지며(SNI로 선택) `host`가 그 도메인인 서비스만 제공합니다. `proxy.host` 자체, 그 하위 도메인, 중복은 쓸 수 없습니다. 없거나 `[]`이면 이전과 같습니다. [추가 도메인](https-proxy.md#추가-도메인) 참고 |
| `proxy.cfEnvFile` | `CLOUDFLARE_API_TOKEN`이 들어 있는 파일. 기본 `~/.config/devhub/cf.env`. token은 사용자가 관리 UI의 "설정"에 입력하거나(또는 파일을 직접 만들어) 두는 것이며 agent는 절대 다루지 않습니다 |
| `proxy.certDir` | 인증서 디렉터리. 기본 `~/.config/devhub/certs` |
| `proxy.rules` | 선언적 특별 규칙. 서비스 경로보다 우선합니다. 아래 참고 |
| `tls.mode` | 인증서 출처: `letsencrypt`(기본. 설정하지 않으면 이것), `local-ca`(devhub가 루트 CA를 생성해 거기서 발급. [https-proxy.md](https-proxy.md#로컬-calets-encrypt-없이) 참고), `custom`. 예전 설정은 바꿀 필요가 없습니다 |
| `tls.certFile`, `tls.keyFile` | `custom` 전용: PEM 인증서와 암호화되지 않은 개인 키. 경로는 홈 디렉터리 아래 |
| `tls.dnsProvider` | DNS-01 공급자: `cloudflare`(기본. `tls` 블록이 없을 때도) 또는 `duckdns`. 예전 설정은 바꿀 필요가 없습니다 |
| `tls.duckdnsEnvFile` | `duckdns` 전용. `DUCKDNS_TOKEN`이 들어 있는 파일. 기본 `~/.config/devhub/duckdns.env` |
| `tls.txtResolvers` | `duckdns` 전용, 선택. 전파 확인용 리졸버: `doh`(DoH URL. 프록시 경유)와 `udp`(IP). 각각 덮어쓸 수 있고 빈 배열 = 비활성화 |
| `tls.duckdnsSetIp` | `duckdns` 전용. 기본 `true`(없으면 `true`. 명시적인 `false`는 유지됨). 연결 테스트와 인증서 요청 때 A 레코드가 `127.0.0.1`이 아니면 devhub가 설정하고 반영될 때까지 기다립니다. `false`이면 devhub는 내 DNS 레코드를 갱신하지 않습니다. duckdns.org에서 직접 설정하세요 |
| `stacks` | 스택: 이름과 멤버 배열의 대응. 멤버는 서비스 key로 쓰며 `"@스택 이름"`은 다른 스택을 참조합니다 |

UI에서 서비스를 편집하면 저장할 때 먼저 key가 고유한지, path와 port가 충돌하지 않는지, `cmd`가 비어 있지 않은지, `cwd`에 `..`가 없는지, 스택에 순환 참조가 없는지 검증합니다.

## prestart

서비스에는 시작 전 단계 `{ "cmd", "cwd", "when", "watch" }`를 정의할 수 있습니다(`cwd`와 `watch`는 worktree 기준 상대).

- `when: "always"`: 시작할 때마다 실행합니다.
- `when: "changed"`: 이전에 성공한 기록이 없거나(worktree를 전환한 뒤 포함), git HEAD가 다르거나, `watch`의 파일(폴더, 파일, 또는 `*`를 포함한 glob. `node_modules`는 건너뜀)이 마지막 성공 시각보다 새로울 때만 실행합니다.
- 단계는 순서대로 실행되며 하나라도 실패하면 시작이 중단되고 이유가 표시됩니다. 예: `npm ci`에 `watch: ["web/package-lock.json"]`.

"다시 빌드"는 모든 prestart 단계를 강제로 실행합니다. [usage.md](usage.md#prestart와-다시-빌드)를 참고하세요.

## 정시 재시작

일부 개발 서버는 개발 모드의 라이선스가 하루만 유지되므로(예: 매일 만료되는 라이선스) 매일 재시작해야 합니다. 서비스에 `restartAt`(HH:MM 시각의 선택적 목록)을 설정하면 devhub가 그 시각에 매일 자동으로 재시작합니다.

```jsonc
"services": { "api": { "restartAt": ["04:00", "13:30"], … } }
```

- **시각**: `HH:MM`, 24시간제이며 **devhub를 실행 중인 컴퓨터의 로컬 시간**입니다. `4:00`은 `04:00`으로 채워지고 중복은 합쳐지며 목록은 정렬됩니다. 최대 24개. 매일 반복되며 요일이나 cron은 지원하지 않습니다.
- **실행 중인 서비스만 재시작됩니다**: 그 시각에 서비스가 중지된(또는 중지 중인) 상태라면 아무 일도 일어나지 않고 **시작되지 않으며** 로그도 남기지 않습니다. devhub가 시작하지 않은 외부 프로세스가 port를 점유한 경우("점유됨")도 그대로 둡니다.
- **수동 "재시작"과 같은 흐름**: 이전 것을 중지하고 새로 시작하며, 같은 worktree, prestart 규칙(변경되지 않은 `when: changed` 단계는 다시 실행되지 않음), `dependsOn`, 컨테이너 사전 빌드, 서비스의 사용 중 잠금(사용 중이면 재시작이 실패하고 기록됨)이 적용됩니다. 준비 상태를 기다리지 않으며 상태 표시는 평소처럼 상태 점검이 보여 줍니다.
- **agent가 claim한 서비스: 건너뜀**. claim은 그 서비스를 건드리지 않겠다는 합의이므로 정시 재시작은 건너뛰고 기록하며(보유자와 시각) **보충하거나 재시도하지 않습니다**. 다음 시각 슬롯은 정상적으로 확인합니다. claim은 최대 4시간이므로 보통 다음 슬롯 전에 만료됩니다.
- **놓친 시각은 보충하지 않습니다**: devhub 서버가 실행 중이 아니었거나 컴퓨터가 절전·최대 절전 상태였다면 돌아온 뒤 놓친 재시작을 실행하지 않습니다(기록도 하지 않음). 서버는 시작한 시점부터 세기 시작합니다. 허용되는 지연은 2분이며, 2분 안에 알아챈 슬롯(예: 절전에서 깨어난 직후)은 실행되고 그보다 오래된 것은 놓친 것으로 칩니다. 30초마다 확인하므로 실제 재시작은 설정보다 최대 약 30초 늦을 수 있습니다.
- **기록**: 모든 자동 재시작(성공과 실패)과 claim 때문의 건너뜀은 [활동 기록](usage.md#활동-기록)에 기록됩니다(실행 주체는 "시스템", 동작은 "정시 재시작" 또는 "정시 재시작 건너뜀". 실패는 이유와 소요 시간 포함). 프로세스 서비스는 서비스 로그에도 한 줄이 남습니다(`[devhub] … scheduled restart (04:00) done`. 컨테이너의 로그는 엔진에서 오므로 컨테이너에는 활동 기록만 있습니다).
- **다음 시각 표시**: 서비스가 실행 중이면 그 행의 상태 아래에 "다음 재시작 04:00"이 표시됩니다(오늘이 아니면 "내일"이나 날짜). `devhub status`, `devhub service restart-at <service>`, `/api/state`의 `nextRestartAt`(밀리초 타임스탬프)도 이를 제공하며 중지 중에는 `null`입니다.
- **설정하는 곳**: 서비스 편집기의 "정시 재시작" 섹션(시각을 쉼표나 공백으로 구분). CLI／MCP는 `devhub service restart-at <service> add|remove|set|clear|list <HH:MM ...>`(여러 개를 한꺼번에. [agents.md](agents.md#정시-재시작agent용) 참고). `service update <service> --set 'restartAt=["04:00"]'`도 됩니다. `restart-at`은 이 필드 하나만 바꾸며 서비스 전체를 검증하지 않고 즉시 적용됩니다(서비스나 devhub를 재시작할 필요가 없음). 일반적인 서비스 편집(`restartAt` 포함)도 이 필드는 즉시 적용되지만 나머지 필드는 다음 시작에 적용됩니다.
- **하위 호환**: 이 필드는 선택이며 없는 서비스는 이전과 똑같이 동작합니다. 설정 파일 형식 버전은 4가 됩니다(선택 필드만 추가되었으며 시작할 때 백업과 함께 자동으로 변환됩니다).

![서비스 편집기의 "정시 재시작" 섹션](../images/en/restart-at-editor.png)

## worktree 초기화

새 worktree에는 git이 무시하는 설정 파일(`.env`, `appsettings.Development.json` 등)도 `node_modules`도 없습니다. `worktreeInit`을 설정해 두면 devhub가 **worktree에서 그 프로젝트의 서비스를 처음 시작할 때**(prestart 직전) 이를 채우고 `state.json`에 기록하며 멱등입니다. 모두 선택 사항이며 설정이 없는 프로젝트는 이전과 똑같이 동작하고, 메인 checkout 자체는 절대 건드리지 않으며, devhub가 worktree 생성을 감지하거나 폴링하지도 않습니다.

```jsonc
"worktreeInit": {                       // 최상위. 키는 프로젝트(repo) 이름
  "my-app": {
    "copy": [".env*", "appsettings.*.json", "config/*.local"],   // gitignore 패턴
    "deps": [                                                    // 생략 = 루트와 각 서비스의 cwd를 자동 감지
      { "path": "", "mode": "auto" },                            // path는 worktree 기준 상대. 빈 문자열 = 루트
      { "path": "web", "mode": "install" }
    ]
  }
}
```

**프로젝트 단위와 서비스 단위**: 설정하는 곳은 두 군데이며 실행할 때 병합되므로 하나를 고를 필요가 없습니다.

| | 프로젝트 단위 `worktreeInit.<프로젝트>` | 서비스 단위 `services.<key>.worktreeInit` |
|---|---|---|
| 범위 | 프로젝트 전체가 공유 | 프로세스 서비스 하나(컨테이너에는 worktree가 없어 설정할 수 없음) |
| `copy` | gitignore 패턴 목록. worktree 루트 기준 상대 | gitignore 패턴 목록. **서비스의 `cwd` 기준 상대**(아래 참고). 앞의 `/`는 worktree 루트 |
| `run` | 명령 목록. worktree 루트에서 실행 | 명령 목록. 서비스의 `cwd`에서 실행(아래 "초기화 후 명령" 참고) |
| `deps` | `[{ path, mode, cmd? }]`. 디렉터리마다 항목 하나 | 단일 전략 `auto`/`install`/`none`(`none`은 `off`와 같으며 `off`로 저장됨). **서비스의 `cwd`가 속한 의존성 디렉터리**에 적용됩니다(`cwd`에서 위로 올라가며 lockfile이나 프로젝트 파일이 있는 가장 가까운 디렉터리. 그래서 모노레포 루트의 lockfile도 찾습니다) |

- **서비스 단위 `copy`는 서비스의 `cwd`를 기준**으로 하며 gitignore 의미를 따릅니다. 슬래시가 없는 패턴(`.env`, `appsettings.*.json`)은 `cwd` 아래 어떤 깊이에서든 일치하고, 슬래시가 있는 패턴(`config/*.local`)은 `cwd`에 고정됩니다. 앞에 `/`가 붙은 패턴은 항상 worktree 루트입니다(`/.env`). `cwd` 밖의 파일을 복사하는 방법입니다(예: `envFile`이 상위 디렉터리를 가리키는 경우). `cwd`가 루트인 서비스에서는 둘이 같습니다. 패턴에는 `..`를 쓸 수 없으므로 worktree 밖으로 나갈 수 없습니다. `!` 부정 접두사도 평소처럼 동작합니다. 병합할 때는 루트에 고정된 패턴으로 변환되며(`cwd`가 `src/api`인 `.env` → `/src/api/**/.env`) worktree 초기화 페이지의 "유효"에는 변환된 결과가 표시됩니다.
- **병합 규칙**: `copy`는 프로젝트 단위, 모든 서비스, `.worktreeinclude`의 합집합입니다. `deps`는 프로젝트 단위에서 시작하며(미설정 시: 자동 감지한 루트와 각 서비스의 `cwd`) 서비스의 전략이 그것이 속한 디렉터리의 항목을 **덮어씁니다**(항목의 `cmd`는 유지). 여러 서비스가 같은 디렉터리를 설정하면 key 순서로 마지막 것이 우선합니다.
- **서비스 단위만으로도 활성화됩니다**: 프로젝트 단위가 전혀 없고 서비스 하나에만 `worktreeInit`이 있어도 그 프로젝트의 서비스를 처음 시작할 때 초기화됩니다. 두 단계가 모두 없는 프로젝트는 이전과 똑같이 동작합니다.
- `deps`가 없는 서비스는 프로젝트 단위를 따릅니다. UI에서 무엇이 무엇을 덮어쓰는지 보려면: "worktree 초기화" 페이지에 각 서비스의 덮어쓰기와 각 프로젝트의 병합된 실제 결과가 나열됩니다.

```jsonc
"services": {
  "api": { "repo": "my-app", "cwd": "src/api", "cmd": "dotnet10 run",
           "worktreeInit": { "copy": ["appsettings.Local.json"], "deps": "install" } }   // 서비스 단위: copy는 cwd(src/api) 기준 상대
}
```

**설정하는 곳**: 헤더의 worktree 초기화 버튼(프로젝트 단위: 보기, 편집, 병합 결과 확인). 서비스 편집기의 "worktree 초기화" 섹션(서비스 단위. 두 곳 모두 "제안 채우기"가 있습니다). CLI에서는 프로젝트 단위는 `worktree-init set`, 서비스 단위는 `service update <service> --set 'worktreeInit={...}'`입니다.

**설정 파일 복사**(`copy`):

- 프로젝트의 **메인 checkout**에서 worktree로 복사됩니다. 복사되는 것은 **git이 무시하고 패턴에 일치하는** 파일뿐입니다. 추적되는 파일이나 아직 git에 추가하지 않은 파일은 복사되지 않으며 `node_modules`, `bin`, `obj`, `dist`, `build`, `.next`, `.venv` 같은 빌드 출력과 캐시는 항상 제외됩니다. 패턴은 `.gitignore`와 같은 문법을 쓰며(일치 판정은 git이 직접 합니다) 프로젝트 루트의 `.worktreeinclude`(Claude Code와 Codex의 관례이며 이것도 gitignore 문법)도 읽어 `copy`와 병합합니다.
- 이미 있는 대상은 **절대 덮어쓰지 않습니다**. 경로는 worktree 밖으로 나갈 수 없습니다(`..`와 절대 경로는 거부되며 대상 경로 중간의 symlink가 worktree 밖을 가리키면 아무것도 쓰지 않습니다). symlink이거나 10 MB를 넘는 원본은 건너뛰며 한 번 실행에 최대 1000개 파일입니다. 파일 권한은 유지됩니다.
- 로그(`[devhub] worktree 초기화：複製 <path>`)에는 경로만 기록되며 내용은 절대 기록되지 않습니다.
- 기록이 없을 때, 패턴(`.worktreeinclude` 포함)이 바뀌었을 때, 또는 수동 `apply`일 때만 실행됩니다. 메인 checkout의 설정 파일에 대한 이후의 편집은 자동으로 동기화되지 않습니다.

**의존성**(`deps`): 디렉터리마다 항목 하나이며 `mode`는 `auto`(기본), `install`, `off`입니다. `deps`가 없으면 worktree 루트와 프로젝트의 각 서비스의 `cwd`를 자동 감지하며 모두 `auto`입니다.

| 관리자 | 감지 방법 | 설치 명령 |
|---|---|---|
| npm | `package.json` + `package-lock.json` | `npm ci --prefer-offline` |
| pnpm | `package.json` + `pnpm-lock.yaml` | `pnpm install --frozen-lockfile` |
| yarn | `package.json` + `yarn.lock` | `yarn install --frozen-lockfile`(yarn 2 이상은 `--immutable`) |
| dotnet, uv, go | `*.sln`/`*.csproj`, `uv.lock`, `go.sum` | `dotnet restore`, `uv sync --frozen`, `go mod download` |

- **node(npm, pnpm, yarn)의 `auto`**: worktree의 lockfile이 메인 checkout의 것과 같고 메인 checkout이 설치되어 있으면(`node_modules`가 있음) `node_modules`는 메인 checkout의 디렉터리에 링크됩니다(즉시 끝나고 디스크도 쓰지 않음). 다르면 링크를 **먼저 제거**한 뒤 실제 설치를 실행합니다. **시작할 때마다 확인하므로** 브랜치 전환으로 lockfile이 바뀌면 자동으로 설치로 바뀌고 다시 같아지면 링크로 돌아갑니다. 링크가 있는 상태에서 설치하는 일은 없습니다(메인 checkout의 `node_modules`를 수정하게 되므로). 설치하기 전에는 항상 링크를 제거하고 한 번 더 확인합니다.
- devhub가 만들지 않은 `node_modules`는 그대로 둡니다. worktree에 이미 있는 실제 디렉터리는 그대로 유지되며(로그와 결과에 `kept`로 보고됨) devhub가 직접 설치한 것만 lockfile이 같아졌을 때 링크로 교체됩니다.
- `install`: 항상 실제 설치이며 링크는 절대 쓰지 않습니다. 일부 도구는 worktree 밖의 경로를 거부하므로(예: Next.js/Turbopack) 그 디렉터리에는 `install`을 설정하세요. `off`: 아무것도 하지 않습니다. `cmd`는 설치 명령을 덮어씁니다(예: `{ "path": "web", "mode": "install", "cmd": "npm ci" }`).
- 다른 생태계(dotnet, uv, go)에서는 `auto`가 권장 명령을 로그에 출력하기만 하고(lockfile마다 한 번) 아무것도 실행하거나 링크하지 않습니다. `mode: "install"`이면 실행합니다(lockfile마다 한 번).
- 설치 실패(종료 코드 포함)는 그 시작을 중단하고 로그를 남깁니다. 고친 뒤 다시 시작하면 재시도합니다. 직접 쓴 `worktreeInit`에 오류가 있으면 조용히 건너뛰지 않고 그 프로젝트의 서비스 시작을 막습니다(400, 메시지에 필드 이름이 나옵니다).
- 제한: 링크는 lockfile만 비교하며 메인 checkout의 `node_modules`가 자신의 lockfile과 실제로 동기화되어 있는지는 확인하지 않습니다(메인 checkout에서 `npm ci`를 잊었다면 worktree는 오래된 내용에 링크됩니다).

**초기화 후 명령**(`run`): 복사와 링크로 처리할 수 없는 로컬 전용 설정을 위한 것입니다. 예를 들어 git이 추적하지만 메인 checkout에서 로컬로 수정하고 `git update-index --skip-worktree`로 숨긴 파일(새 worktree에는 git 버전이 들어갑니다). 프로젝트 단위와 서비스 단위 모두 선택적 `run`이 있으며 명령 문자열 목록입니다(항목마다 하나, 줄바꿈 없음).

```jsonc
"worktreeInit": { "my-app": { "run": ["echo init $DEVHUB_WORKTREE"] } },          // 프로젝트 단위: worktree 루트에서 실행
"services": {
  "web": { "repo": "my-app", "cwd": "src/frontend", "cmd": "npm run dev",
           "worktreeInit": { "run": [
             "cp \"$DEVHUB_MAIN_CHECKOUT/src/frontend/next.config.ts\" next.config.ts",
             "git update-index --skip-worktree next.config.ts"                   // 서비스 단위: 서비스 cwd(src/frontend)에서 실행
           ] } }
}
```

- **언제, 어떤 순서로**: 설정 파일 복사와 의존성 동기화 **뒤에** 순서대로 실행합니다. 병합은 `copy`를 따릅니다: **프로젝트 단위가 먼저, 그다음 서비스 단위**(서비스는 key 순), 각 단계는 목록 순서. 의존성이 실패했을 때는 실행하지 않습니다.
- **worktree마다 한 번**: 모든 명령이 성공한 뒤에만 `state.json`에 기록되며 다시 실행되지 않습니다(이미 초기화된 worktree에서는 `run`을 편집해도 다시 실행되지 않음). `worktree-init apply --force`가 다시 실행하므로 명령은 반복해도 안전하게 만드세요. 메인 checkout에서는 절대 실행되지 않습니다.
- **환경**: prestart와 같은 셸(POSIX는 `sh -c`, Windows는 `cmd.exe /c`이므로 거기서는 cmd 문법으로, `%VAR%` 변수를 써서 작성). 서비스의 환경(정리된 변수에 서비스의 `env`/`envFile`을 더한 것. `envFile`이 없어도 막지 않음). 추가 변수: `DEVHUB_MAIN_CHECKOUT`(메인 checkout 경로), `DEVHUB_WORKTREE`(worktree 경로), `DEVHUB_REPO`(프로젝트 이름). 서비스 단위에는 `DEVHUB_SERVICE`(서비스 key)와 `DEVHUB_SERVICE_CWD`(서비스 cwd의 절대 경로)가 추가됩니다.
- **실패**: 0이 아닌 값으로 종료한 명령이 있으면 나머지는 멈추고 초기화는 실패로 표시되며 **서비스는 시작되지 않습니다**(실패하는 prestart와 같음). 메시지에는 어느 명령인지와 종료 코드가 나오고 출력은 서비스 로그(`apply`에서는 `worktree-init.log`)에 들어가며 조작한 사람은 감사 로그에서 실패 메시지를 볼 수 있습니다. 아무것도 기록되지 않으므로 다음 시작에서 재시도합니다. 명령 하나는 10분 뒤 타임아웃되며 시간이 초과되면 종료되고 실패로 칩니다.
- **prestart와의 차이**: `run`은 "worktree마다 한 번" 하는 설정입니다(`envFile`/`requires` 검사 앞에서 실행되므로 필요한 파일을 마련할 수 있음). prestart는 그 `when` 규칙에 따라 "시작할 때마다" 실행되는 빌드 단계입니다(그 검사들 뒤).
- **보안**: 명령은 내 설정 파일에서 오며 prestart처럼 신뢰되고 샌드박스는 없습니다. 로그에는 명령과 디렉터리만 출력되며 환경 변수 값은 절대 출력되지 않습니다. 명령에 비밀을 넣지 마세요.

- **Windows**: 디렉터리 링크는 junction이며 **개발자 모드도 관리자 권한도 필요 없습니다**. 만들기에 실패하면 실제 설치로 대체하고 로그에 그렇게 기록합니다.

**자동 제안(서비스별)**: 제안은 *설정된 서비스*를 바탕으로 합니다. 서비스가 있는 프로젝트만 대상이며(서비스가 없는 프로젝트는 나열되지 않음) 범위는 각 서비스의 `cwd` 단계(하위 디렉터리는 검색하지 않음)와 선언된 `envFile`입니다. `.env*`, `appsettings*.json`, `*.local`, `*.local.*` 같은 설정 패턴에 일치하는 git이 무시하는 파일. 의존성은 `cwd`에서 위로 올라가며 가장 가까운 lockfile이나 프로젝트 파일 디렉터리입니다. repo 전체를 스캔하는 일은 없으며 경로만 나열하고 파일 내용은 절대 읽지 않습니다. 서비스 하나에는 `devhub worktree-init suggest --service <service>`(또는 서비스 편집기의 "제안 채우기". 저장하지 않은 `cwd`/`envFile`도 사용 가능), 프로젝트에는 `suggest <프로젝트>`/`--all`을 쓰세요. **계층화**: 단일 서비스의 `cwd`에 속한 설정 파일과 의존성 디렉터리는 그 서비스의 서비스 단위로 제안됩니다(`serviceProposals`. 패턴은 서비스 `cwd` 기준 상대이고 `deps`는 `auto`). 프로젝트 단위 `proposal`에는 여러 서비스가 공유하거나 서비스의 `cwd` 밖에 있는 항목(다른 곳을 가리키는 `envFile`)만 들어가며 바로 `set`에 넘길 수 있습니다. 서비스가 하나인 프로젝트에서는 `proposal`이 보통 비어 있습니다.

**agent에게 설정을 맡기기**: `devhub worktree-init suggest --all`은 서비스가 있는 모든 프로젝트의 후보를 만듭니다(이미 설정이 있는 프로젝트는 표시되며 자동으로 덮어쓰지 않습니다). 검토한 뒤 `devhub worktree-init set --all --file <제안된 JSON>`으로 모두 기록하거나 `set <프로젝트>`로 하나씩 기록합니다. 서비스 하나에는 `suggest --service <service>`를 실행해 서비스 단위를 `service update`로 기록합니다. 기존 worktree에는 `devhub worktree-init apply <프로젝트> --worktree <경로>`를 씁니다(`--force`는 복사와 링크를 다시 하고 devhub가 이전에 설치한 의존성을 다시 설치합니다). [agents.md](agents.md#자주-쓰는-명령)를 참고하세요.

## 스택

`stacks`의 멤버는 서비스 key 또는 `"@스택 이름"`(다른 스택을 참조하며 중첩할 수 있음)입니다. 시작은 `dependsOn` 그래프를 따라 병렬로 이루어집니다. 의존성이 없거나 의존 대상이 준비된 멤버가 함께 시작하며 각자 자기 port를 기다립니다(타임아웃은 `stackTimeoutSec`. 동시에 실행되는 수는 `stackConcurrency`가 상한을 정합니다). **멤버 사이에 `dependsOn`이 없으면 독립적인 것으로 보고 함께 시작하며 더 이상 멤버 순서대로 하나씩 시작하지 않습니다**. 순서가 중요한 곳에는 `dependsOn`을 쓰거나 `stackConcurrency`를 `1`로 해서 하나씩 하는 동작으로 돌아가세요(의존성 순서가 먼저이고 없으면 멤버 순서). 조작 방법은 [usage.md](usage.md#스택)를 참고하세요.

## 의존성과 상태 점검

두 필드 모두 선택 사항이며 없으면 동작은 예전 버전과 똑같습니다. 필드 이름은 docker compose를 따랐습니다(`depends_on`의 condition과 `healthcheck`의 interval／timeout／retries／start_period). 시간은 항상 초이며 필드는 `Sec`로 끝납니다.

```jsonc
"shopApi": {
  "dependsOn": { "shopDb": "service_healthy" },   // 약식 ["shopDb"] = service_started
  "healthcheck": { "http": "/health" }            // 한 줄이면 충분
}
```

**dependsOn**: `["a", "b"]` 또는 `{ "a": "service_healthy" }`(`{ "a": { "condition": "service_healthy" } }`도 받습니다).

| condition | 의미 |
|---|---|
| `service_started`(기본) | 의존 대상의 port가 대기 중(컨테이너는 실행 중) |
| `service_healthy` | 의존 대상의 상태 점검이 통과. 의존 대상에 `healthcheck`가 없으면 `service_started`와 같음. 컨테이너 서비스는 엔진이 보고하는 상태(`readyCmd` 포함)를 봄 |

- 스택을 시작하거나 재시작할 때 멤버는 의존성 그래프를 따라 스케줄됩니다. 멤버는 의존 대상이 조건을 충족하는 즉시 시작하며(관련 없는 멤버를 기다리지 않음) 동시에 최대 `stackConcurrency`개가 실행됩니다. 스택에 포함되지 않은 의존 대상은 (compose처럼) 자동으로 끌어들이며 스택이 중지될 때 함께 중지됩니다(아직 다른 실행 중인 스택에 속해 있으면 유지). 프로젝트의 "모두 시작"도 같은 방식으로 동작합니다. 재시작에서는 중지 단계가 의존성의 역순(하위부터)으로 병렬 실행되며 모든 중지가 끝난 뒤에야 시작 단계가 시작됩니다. 중지에 실패한 멤버와 그에 묶인 멤버는 시작하지 않고 나머지는 정상적으로 재시작됩니다. 스택이나 프로젝트의 중지도 하위가 먼저이며 병렬입니다. 중지 실패가 하나 있어도 나머지는 중단되지 않습니다.
- 하위 서비스를 시작하기 전에 devhub는 각 의존 대상이 조건을 충족하기를 기다립니다(타임아웃은 `stackTimeoutSec`). 실패하면 그것에 (직접 또는 간접으로) 의존하는 것은 시작하지 않고 이유와 함께 `blocked`로 표시되며, 관련 없는 멤버는 평소처럼 끝나고 전체 결과는 실패가 되어 실패한 서비스와 막힌 서비스가 나열됩니다. 오류는 `web not started: dependency db did not reach service_healthy within 120 seconds (http /health HTTP 503)`처럼 이유를 알려 줍니다. 의존 대상 자신이 먼저 종료되면 즉시 실패합니다.(실제 메시지는 중국어입니다: `web 未啟動：依賴 db 未達 service_healthy，120 秒內未通過（http /health HTTP 503）`.)
- 서비스를 단독으로 시작할 때는 그 의존 대상이 이미 준비되어 있어야 하며 그렇지 않으면 409(`devhub` CLI는 exit 1)를 반환하고 누구를 먼저 시작해야 하는지 알려 줍니다. devhub가 의존 대상을 대신 시작하지는 않습니다.
- 저장할 때의 검증: 의존 대상은 존재해야 하고 자기 자신에 의존할 수 없으며 순환해서는 안 됩니다(오류 메시지에 `dependency cycle: a → b → a`처럼 경로가 들어갑니다). 직접 쓴 설정에 순환이 있으면 시작이 같은 메시지로 400을 반환합니다. 다른 서비스가 의존하는 서비스는 삭제할 수 없습니다.
- `service_completed_successfully`는 아직 지원하지 않습니다(devhub는 오래 실행되는 서비스를 관리하므로). 오류 메시지가 설명합니다.

**healthcheck**(프로세스 서비스): `http`, `tcp`, `exec` 중 하나를 고릅니다.

```jsonc
"healthcheck": { "http": "/health" }                                  // GET 127.0.0.1:<port>/health, 200–399이면 통과
"healthcheck": { "http": { "path": "/ping", "status": [200, 204] } } // 나열한 상태 코드만 받습니다
"healthcheck": { "tcp": true }                                       // 서비스 port에 연결할 수 있음. 다른 port 번호를 쓸 수도 있음
"healthcheck": { "exec": "curl -fs localhost:5000/ping", "intervalSec": 10, "retries": 5, "startPeriodSec": 30 }
```

| 필드 | 기본 | 범위 | 설명 |
|---|---|---|---|
| `intervalSec` | 5 | 1–3600 | 프로브 간격 |
| `timeoutSec` | 3 | 1–60 | 프로브 한 번의 타임아웃(exec 타임아웃은 명령을 종료시킴) |
| `retries` | 3 | 1–20 | 몇 번 연속 실패해야 unhealthy로 칠지 |
| `startPeriodSec` | 0 | 0–3600 | 시작 유예 기간: 첫 성공 전의 이 시간 안의 실패는 세지 않음 |

- `exec`는 서비스가 실행 중인 worktree에서(`cwd`를 더해) 셸을 통해 실행되며 exit 0이면 통과입니다. `http`／`tcp`는 devhub 프록시를 거치지 않고 서비스 port에 직접 연결합니다.
- 상태: `starting`(첫 성공 전) → `healthy` → `unhealthy`(연속 실패가 `retries`에 도달). 한 번 성공하면 `healthy`로 돌아갑니다. 서비스 매트릭스의 상태 열에 표시되며(unhealthy에 마우스를 올리면 마지막 오류) `devhub status --json`의 `health`와 `healthError`에도 나옵니다. `healthcheck`가 없는 프로세스 서비스에는 `health` 필드가 없습니다. 프로브는 백그라운드 스냅샷으로 구동되며(누군가 UI를 열어 두었거나 API를 호출하는 동안 2.5초마다) 아무도 조회하지 않을 때는 이루어지지 않습니다. `unhealthy`는 정보일 뿐이며 **서비스가 자동으로 재시작되는 일은 없습니다**.
- 컨테이너 서비스에도 `healthcheck`를 설정할 수 있습니다(`exec`는 컨테이너 안에서 실행되고 `http`／`tcp`는 호스트에서 공개된 port에 연결합니다). compose 서비스의 상태 점검은 compose 파일에 쓰며 devhub는 엔진이 보고하는 결과를 읽습니다. 다음 절과 [containers.md](containers.md)를 참고하세요.

![서비스 편집기: 의존성과 상태 점검 필드](../images/en/service-editor.png)

## 준비 상태 모델

"준비됨"의 정의는 하나뿐입니다: 서비스 상태가 `running`이고 `health`가 `starting`도 `unhealthy`도 아닌 것. UI, `devhub status --json`(`ready`, `health`, `healthError`), `dependsOn`의 `service_healthy`, 스택 시작 대기가 모두 같은 판정을 씁니다. 다른 것은 `health`를 얻는 곳뿐입니다.

| 서비스 | 준비 조건(순서대로) | health의 출처 |
|---|---|---|
| 프로세스 | port 대기 → `healthcheck`가 있으면 통과해야 함 | `healthcheck`(devhub가 프로브) |
| 컨테이너(`kind: container`) | 컨테이너 실행 중 → 이미지에 상태 점검이 있으면 healthy여야 함 → port 대기 → `healthcheck`가 있으면 통과해야 함 | 엔진의 보고와 devhub의 `healthcheck`를 병합(하나라도 unhealthy면 unhealthy, 하나라도 starting이면 starting) |
| compose | 모든 멤버 실행 중 → 상태 점검이 진행 중이거나 실패 중인 멤버 없음 → port 대기 | 엔진이 보고하는 멤버의 상태 |

필드 대응(process-compose의 `readiness_probe`와 docker compose의 `healthcheck`에 가깝게 맞추는 중):

| 필드 | 적용 대상 | 설명 |
|---|---|---|
| `healthcheck` | 프로세스, 컨테이너 | 통합된 프로브 설정(`http`／`tcp`／`exec`와 interval／timeout／retries／start_period). 프로세스의 `exec`는 worktree에서 실행되고 컨테이너의 `exec`는 컨테이너 안에서 실행되며(공백으로 구분된 인자이며 셸을 거치지 않음) `http`／`tcp`는 호스트에서 공개된 `port`에 연결합니다 |
| `readyCmd` | 컨테이너 | **예전 형식이며 `healthcheck: { "exec": "<readyCmd>", "timeoutSec": 15 }`와 같습니다**. 예전 설정은 바꿀 필요가 없고 똑같이 동작합니다. 이것과 `healthcheck` 중 하나만 쓰세요(둘 다 쓰면 거부됨). 새 설정은 `healthcheck`를 써야 합니다 |
| 이미지의 `HEALTHCHECK` | 컨테이너, compose | 엔진이 실행합니다. devhub는 결과를 읽기만 하며 설정할 것은 없습니다 |

차이는 정확히 하나입니다: 예전 `readyCmd`에서는 통과할 때까지 상태가 "시작 중"으로 남았지만 이제 프로세스 서비스와 같아졌습니다. 통과하기 전에는 `starting`, 연속 실패가 `retries`(기본 3)에 도달하면 `unhealthy`(상태는 계속 실행 중이며 자동 재시작은 없음), 회복하면 `healthy`로 돌아갑니다.

**하지 않은 것**: process-compose는 readiness(트래픽을 받을 수 있는가)와 liveness(실패 시 재시작)를 두 세트의 프로브로 나누지만, devhub에는 한 세트뿐이며 `unhealthy`로 서비스가 자동 재시작되는 일은 없습니다. 개발에서는 자동 재시작이 문제를 가리는 경우가 많습니다. 필요할 때는 `devhub restart`를 쓰세요.

## 재현 가능한 실행 환경

목표는 "다른 컴퓨터, 다른 worktree, 다른 agent에서도 같은 서비스 환경을 얻는 것"입니다. 모두 선택 사항이며 없으면 동작은 이전과 같습니다. 쓰고 싶을 때는 한두 줄이면 됩니다.

```jsonc
"shopApi": {
  "envFile": [".env", ".env.local"],              // worktree 기준 상대. 뒤의 파일이 앞의 파일을 덮어씀
  "env": { "PORT": "5601" },                      // envFile보다 우선
  "requires": { "node": ">=22", "dotnet": "10" }  // 시작 전에 도구 버전을 확인
}
```

![환경 스냅샷](../images/en/env-repro.png)

**envFile**(프로세스 서비스): 문자열 또는 목록이며 항목은 `{ "path": ".env.local", "required": false }`(파일이 없어도 됨)로 쓸 수도 있습니다. 경로는 worktree 기준 상대이며(`cwd`가 아님) `..`를 포함할 수 없습니다.

- 우선순위(낮음 → 높음): devhub가 정리한 상속 환경([agents.md](agents.md#환경-변수-정리) 참고) → `envFile`(목록에서 뒤의 파일이 우선) → 설정의 `env`.
- 형식: `KEY=VALUE`, `export KEY=VALUE`, `#` 주석, 작은따옴표(리터럴), 큰따옴표(`\n` `\t` `\"` `\\` 지원). 따옴표 없는 값에서는 공백 뒤의 `#`이 인라인 주석입니다. **변수 확장은 없습니다**(`$HOME`은 그대로 남음). 형식이 잘못된 파일은 파일 이름과 줄 번호만 보고하며 내용을 출력하지 않습니다.
- 필수 파일이 없거나, 읽을 수 없거나, 형식이 잘못되었으면 서비스는 시작되지 않으며(400) 메시지가 어느 파일인지 알려 줍니다.
- 컨테이너 서비스에는 worktree가 없으며 계속 `environment`를 씁니다. `envFile`은 지원하지 않습니다.

**requires**(프로세스 서비스): `{ "도구": "버전 요구 사항" }`. 버전 요구 사항 문법: `22`(접두사 일치, `22.x.y`), `22.1`, `>=22`, `>=22.1 <24`, `^22.1`(같은 메이저이며 그 이상), `~22.1`(같은 마이너이며 그 이상). 도구 이름은 자유입니다(`node`, `dotnet`, `python`, `go`, `java`… `nodejs`／`golang`은 별칭으로 취급). 버전은 `<도구> --version`으로 얻으며(python은 `python3`, go는 `go version`, java는 `java -version`을 사용) devhub가 시작될 때의 `PATH`를 씁니다.

- **일치하지 않으면 서비스가 시작되지 않습니다**(400). 메시지에는 요구 사항, 현재 버전, 제안이 들어 있습니다. 예: `needs node >=22 (source requires): currently 20.1.0; try: nvm install 22 && nvm use 22, fnm use 22, mise use node@22, asdf install nodejs 22`. `mise`가 감지되면 `cmd`를 `mise exec node@22 -- <원래 명령>`으로 바꾸라는 제안도 합니다. **devhub는 버전을 자동으로 설치하거나 전환하지 않습니다.**(실제 메시지는 중국어입니다.)
- 버전을 전환한 뒤에는 서비스가 새 `PATH`를 보도록 devhub를 재시작하세요(devhub는 시작할 때의 환경을 상속합니다).
- **자동 감지**: `requires`가 없어도 devhub는 서비스의 `cwd`와 worktree 루트에 있는 `mise.toml`／`.mise.toml`(`[tools]`), `.tool-versions`, `.nvmrc`, `.node-version`, `global.json`(`sdk.version`. 그 rollForward 규칙을 "같은 메이저이며 그 이상"으로 근사)도 읽으며 같은 도구에서는 처음 발견한 것이 우선합니다(`cwd`가 먼저). 감지된 불일치는 **경고만 하고**(그 서비스의 로그와 환경 스냅샷에 기록) 시작을 막지 않습니다. 예전 설정에는 요구 사항이 선언되지 않았으므로 repo에 `.nvmrc`가 있다는 이유만으로 갑자기 시작되지 않으면 안 되기 때문입니다. `lts/*`나 `system`처럼 비교할 수 없는 형식은 건너뜁니다. 막으려면 `requires`를 명시적으로 쓰세요.

### 지원하는 도구와 버전 파일

확인하는 것은 아래의 알려진 도구뿐이며 자동 감지에서 발견된 다른 도구는 건너뜁니다. `requires`의 도구 이름은 무엇이든 될 수 있습니다. 목록에 없는 것은 `<도구> --version`을 씁니다.

| 도구 | 버전 명령 |
|---|---|
| `node`, `dotnet`, `deno`, `bun`, `npm`, `pnpm`, `yarn`, `ruby`, `php` | `<도구> --version` |
| `python` | `python3 --version`, 실패하면 `python --version` |
| `go` | `go version` |
| `java` | `java -version` |
| `rust` | `rustc --version` |

별칭: `nodejs`는 `node`, `golang`은 `go`로 취급합니다.

| 자동 감지되는 버전 파일(순서대로. 도구마다 처음 발견한 것이 우선) | 도구와 내용 |
|---|---|
| `mise.toml`, `.mise.toml` | `[tools]` 아래의 모든 알려진 도구 |
| `.tool-versions` | asdf 형식, 모든 알려진 도구 |
| `.nvmrc`, `.node-version` | `node` |
| `global.json` | `dotnet`(`sdk.version`, 같은 메이저이며 그 이상) |

| 도구 | 불일치 시 제안하는 전환 방법 |
|---|---|
| `node` | `nvm install`, `fnm use` |
| 모두 | `mise use`, `asdf install` |
| `dotnet` | 지정된 SDK를 설치하고 `PATH`에서 쓸 수 있게 함 |
| `mise` 감지 | `mise exec <도구>@<버전> -- <원래 명령>`도 |

**환경 스냅샷**: "서비스가 실제로 쓰는 환경"을 보여 주며 재현과 agent에 인계할 때 도움이 됩니다. 서비스 편집기의 "환경 스냅샷" 버튼(저장된 설정 기준), `devhub env <service>`, MCP의 `devhub_observe` 액션 `env`(예전 이름 `devhub_env`)가 모두 같은 데이터를 줍니다(`GET /api/services/:key/env`): worktree와 `cwd`, 선언된 환경 변수와 각 변수의 출처(`env` 또는 어느 envFile), envFile이 존재하는지, `requires`와 버전 파일에서 감지한 도구 버전이 일치하는지, 준비 상태 확인. 이름에 token／secret／password／key／credential／auth가 들어 있는 변수의 값은 `***`로 마스킹됩니다(`devhub config export`와 같은 규칙). 설정의 문제는 실패하는 대신 `errors` 아래에 나열되므로 시작되지 않는 이유를 쉽게 볼 수 있습니다. 프로세스 서비스에는 worktree가 필요합니다(선택됨, 실행 중, 또는 `--worktree`／`--here`로 지정).

**도구 체인을 완전히 고정해야 할 때**: devhub는 버전을 *확인*할 뿐 도구를 관리하지 않습니다. 컴파일러, 라이브러리, 시스템 패키지까지 재현 가능한 환경으로 고정하려면(같은 선언이 모든 컴퓨터에서 비트 단위로 같은 환경을 만들도록) [devenv](https://devenv.sh/)(Nix)나 mise／asdf로 먼저 환경을 준비하고 devhub가 서비스를 시작하게 하세요. devhub는 Nix와 연동하지 않습니다.

## 컨테이너 서비스

서비스에는 `kind`가 하나 더 있습니다: `process`(기본, 원래 동작), `container`, `compose`. 엔진의 기본값은 `podman`이며 Docker를 쓰려면 최상위에 `"containerEngine": "docker"`를 설정합니다.

```jsonc
{
  "services": {
    "postgres": {
      "kind": "container",
      "container": "some-postgres",        // 기존 컨테이너의 이름(A-Za-z0-9_.-만 허용)
      "port": 5432,                        // 선택. port가 있으면 준비 상태는 그 대기를 기다림
      "healthcheck": { "exec": "pg_isready -h 127.0.0.1 -p 5432" },  // 선택. 컨테이너 안에서 실행되며 성공해야만 준비됨(예전 형식 "readyCmd": "…"도 동작합니다. "준비 상태 모델" 참고)
      "stopTimeoutSec": 20,
      "image": "docker.io/library/postgres:16",       // 선택. 컨테이너가 없을 때만 만드는 데 사용
      "createArgs": ["-p", "5432:5432", "-e", "POSTGRES_PASSWORD=change-me"]  // 선택. 만들 때만 사용되며 인자마다 항목 하나
    },
    "api": {
      "kind": "container",
      "container": "my-api",
      "repo": "my-app",                    // repo가 있으면 빌드 경로는 선택된 worktree 기준 상대
      "build": "./api",                    // Containerfile／Dockerfile로 빌드. 최소 형식. 자세한 내용은 아래
      "dependsOn": ["postgres"],           // postgres가 준비된 뒤에 시작. dependsOn이 없는 스택 멤버는 함께 시작
      "port": 8080                         // ports가 없으면 기본적으로 8080:8080
    },
    "billing-mq": {
      "kind": "compose",
      "project": "billing-mq",             // compose 프로젝트 이름(-p)
      "repo": "billing",                   // 선택. repo가 있으면 composeFile은 선택된 worktree 기준 상대, 없으면 절대 경로여야 함
      "composeFile": "deploy/compose.yml",
      "port": 15673
    }
  },
  "stacks": { "Demo API": ["postgres", "api"] }   // api는 dependsOn으로 postgres를 기다림
}
```

- `path`와 `port`는 모두 선택입니다: TCP 서비스(데이터베이스)에는 `path`가 없고 port만 표시됩니다. 프록시 경로가 생기는 것은 `path`를 설정했을 때뿐입니다.
- 같은 컨테이너 이름이나 compose 프로젝트 이름을 두 서비스가 쓸 수 없습니다.
- 동작과 제한은 [containers.md](containers.md)를 참고하세요.

**Containerfile／Dockerfile로 빌드하기**(`kind: "container"`. 필드 이름은 Docker Compose를 따랐습니다):

```jsonc
"build": "./api"                                   // 컨텍스트. Containerfile, 그다음 Dockerfile을 자동으로 찾음
"build": { "context": "./api", "file": "Containerfile.dev", "args": { "NODE_ENV": "development" }, "target": "dev" }
"ports": ["8080:80"], "environment": { "LOG_LEVEL": "debug" }, "volumes": ["data:/var/lib/app", "./seed:/seed"]
```

| 필드 | 설명 |
|---|---|
| `build` | 문자열 = 컨텍스트, 또는 객체 `{context, file, args, target}`. `repo`가 있으면 경로는 선택된 worktree 기준 상대입니다(`..` 없음. worktree를 전환하면 그 worktree의 파일로 빌드). `repo`가 없으면 컨텍스트는 절대 경로여야 합니다. `file`은 컨텍스트 기준 상대이며 없으면 devhub는 `Containerfile`, 그다음 `Dockerfile`을 찾습니다 |
| `image` | 선택. `build`가 있을 때는 이미지 이름이며 생략하면 `devhub/<repo>-<key>:<worktree 폴더>`(repo가 없으면 `devhub/<key>:latest`)로 자동 이름이 붙습니다 |
| `ports` | 선택, `host:container`. `build`가 있고 `ports`가 없으면 기본적으로 `port:port`가 공개됩니다 |
| `environment` | 선택, `{이름: 값}` |
| `volumes` | 선택, `소스:컨테이너 경로[:ro]`. 소스는 볼륨 이름, 절대 경로, `build`가 있을 때는 worktree 기준 상대 `./경로`일 수 있습니다 |

`createArgs`처럼 `ports`, `environment`, `volumes`는 컨테이너를 만들 때만 사용됩니다. `build`가 없으면 `image`와 함께 쓸 수도 있습니다(컨테이너는 없을 때만 만들어집니다). `createArgs`는 다른 `run` 인자를 전달할 수도 있습니다. `compose` 서비스는 `build`를 쓰지 않습니다(빌드는 compose 파일에 씁니다).

## proxy.rules

각각 `path`(기본은 정확히 일치, `prefix: true`이면 접두사 일치)와 정확히 하나의 액션이 있습니다.

- `respond`: 직접 응답합니다. 예: `{ "path": "/web/env-config.js", "respond": { "status": 200, "headers": { "Content-Type": "application/javascript" }, "body": "window.__env__ = {...};" } }`.
- `redirect`: 예: `{ "path": "/web", "redirect": { "to": "/web/", "status": 302, "keepQuery": true } }`는 프런트엔드에 끝 슬래시를 붙입니다.
- `proxy`: 지정한 port로 전달하며 지정한 접두사를 제거할 수도 있습니다. 예: HMR WebSocket: `{ "path": "/web/ws", "proxy": { "port": 5201, "stripPrefix": "/web" } }`. `rewritePrefix`, `requestHeaders`, `responseHeaders`, `changeOrigin`, `xForwarded`, `timeout`도 받으며 의미는 서비스 필드와 같습니다.

## 환경 변수

이것들은 설정 파일보다 우선합니다.

| 환경 변수 | 기본 | 설명 |
|---|---|---|
| `DEVHUB_PORT` | `4999` | 관리 UI port. 127.0.0.1에만 바인딩 |
| `DEVHUB_HTTPS_PORT` / `DEVHUB_HTTP_PORT` | `443` / `80` | 리버스 프록시 대기 port |
| `DEVHUB_PROXY` | 활성화 | `off`로 설정하면 리버스 프록시를 비활성화 |
| `DEVHUB_CONFIG` | `~/.config/devhub/services.json` | 설정 파일 위치 |
| `DEVHUB_CF_ENV` | 설정된 `proxy.cfEnvFile` | cf.env 경로. `CLOUDFLARE_API_TOKEN`을 직접 설정할 수도 있습니다 |
| `DEVHUB_CA_DIR` | `~/.config/devhub/ca` | 로컬 CA(`local-ca`)의 루트 인증서와 개인 키 디렉터리 |
| `DEVHUB_CERT_ROOT` | 설정된 `proxy.certDir` | 인증서 디렉터리 |
| `DEVHUB_DNS_PROVIDER` | 설정된 `tls.dnsProvider` | DNS 공급자를 덮어씀 |
| `DEVHUB_DUCKDNS_ENV` / `DUCKDNS_TOKEN` | 설정된 `tls.duckdnsEnvFile` | DuckDNS env 파일 경로. 또는 token을 환경 변수로 직접 제공 |
| `HTTPS_PROXY` / `HTTP_PROXY` / `NO_PROXY` | 없음 | 외부 연결을 회사 프록시로 보냅니다. [https-proxy.md](https-proxy.md#회사-프록시) 참고 |
| `DEVHUB_ACME_ENV` | `production` | `staging`으로 설정하면 Let's Encrypt staging을 씁니다(흐름 검증용. 인증서는 `certs/staging/`에 저장되며 브라우저는 신뢰하지 않음) |
| `DEVHUB_STATE_DIR` | `./.devhub` | 상태와 로그 디렉터리 |
| `ORCA_CLI_COMMAND` | `orca` | Orca CLI 명령 |
| `DEVHUB_URL` | `http://127.0.0.1:4999` | CLI 연결 주소. 127.0.0.1／localhost의 http만 허용합니다. [agents.md](agents.md) 참고 |
| `DEVHUB_ACTOR` / `DEVHUB_SESSION` | `agent` / 자동 도출 | CLI의 실행 주체와 세션 레이블. [agents.md](agents.md) 참고 |

## 설정 파일 형식 버전

`services.json`과 `state.json`은 각각 최상위에 정수 `schemaVersion`을 가집니다(없으면 0이며 0.4.0 이전 형식). 직접 쓸 필요는 없으며 devhub가 관리합니다.

- **예전 형식은 자동으로 변환됩니다**: 서버가 시작할 때 예전 형식을 발견하면 먼저 `services.json.bak-<시각>`으로 백업하고(`state.json`도 마찬가지) 변환해 다시 쓰며, 시작 메시지와 `server.log`에 변환한 내용이 기록됩니다. 변환은 멱등입니다. 현재의 변환: 예전 응답 헤더 필드 `rewriteHeaders`(`proxy.rules[].proxy` 안의 것 포함)는 `responseHeaders`에 병합되며 같은 헤더가 양쪽에 있으면 `responseHeaders`가 우선합니다. 예전 컨테이너 필드 `readyCmd`는 `healthcheck: { "exec": "…", "timeoutSec": 15 }`로 다시 쓰입니다(`healthcheck`가 이미 있으면 `readyCmd`는 그냥 버립니다). 동작은 변환 전과 같습니다. `schemaVersion` 2는 선택적 최상위 `worktreeInit`(과 상태 파일의 `worktreeInit` 기록)을 추가한 것이며 데이터 변환은 필요 없습니다. 버전을 올렸으므로 예전 devhub는 쓰기를 거부하여 필드를 조용히 버리지 않습니다. `schemaVersion` 3은 선택적 서비스 단위 `services.<key>.worktreeInit`을 추가한 것이며 역시 데이터 변환이 필요 없습니다. `schemaVersion` 4는 선택적 서비스 `restartAt`(정시 재시작)을 추가한 것이며 역시 데이터 변환이 필요 없습니다. `schemaVersion` 5는 `worktreeInit`(두 단계 모두)에 선택적 `run`을 추가한 것이며 이것도 데이터 변환이 필요 없습니다.
- **더 새로운 형식은 거부됩니다**: 더 새로운 devhub가 쓴 파일을 예전 것으로 열면(예: 다운그레이드 후) 서버는 시작을 거부하고 아무것도 쓰지 않으며 백업도 만들지 않고, 메시지가 먼저 devhub를 업데이트하라고 안내합니다. `devhub server autostart`나 `server token` 같은 설정을 편집하는 명령도 거부합니다. 다운그레이드하려면 해당 `.bak-*` 백업을 복원하세요.
- **UI나 API에서 저장하면** 현재의 `schemaVersion`이 기록됩니다. 디스크의 파일이 예전 형식이면(예전 버전이 다시 썼거나 수동으로 복원한 경우) 먼저 백업됩니다.
