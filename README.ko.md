# devhub

[繁體中文](README.md)｜[English](README.en.md)｜[日本語](README.ja.md)｜한국어

AI 에이전트가 이끄는 개발을 위한 로컬 개발 도구입니다. Claude Code, Codex, Antigravity가 MCP, CLI, skill을 통해 서비스를 직접 시작·재시작·중지하고, git worktree를 바꾸고, 다른 에이전트가 바꾸지 못하도록 서비스를 예약(claim)하며, 사람은 부탁만 하면 됩니다. 모든 서비스는 내장 HTTPS 리버스 프록시를 통해 하나의 개발 도메인을 함께 쓰고, 웹 UI에서는 에이전트가 한 일을 확인하고 직접 조작할 수도 있습니다.

![devhub](docs/images/en/screenshot.png)

홈페이지: <https://devhub.vantist.dev/ko/> (영어: <https://devhub.vantist.dev/en/>)

> 한국어 문서는 README뿐입니다. 링크된 `docs/`는 영어판(`docs/en/`)이며, 관리 화면은 현재 번체 중국어뿐이고 영어판 문서가 버튼 이름을 번역해 둡니다.

- 서비스 매트릭스와 스택: 원클릭 시작과 중지, 순서 있는 시작, 서비스마다 고르는 worktree, Podman／Docker 컨테이너 지원(컨테이너는 Containerfile／Dockerfile로 빌드할 수 있습니다).
- 서비스 의존성과 상태 점검: `dependsOn`(`service_started`／`service_healthy`)이 시작 순서를 정하고, `healthcheck`(http／tcp／exec. 컨테이너에도 사용 가능)가 healthy／unhealthy를 계속 보여 줍니다. 프로세스와 컨테이너는 하나의 준비 상태 모델을 공유합니다.
- 재현 가능한 실행 환경: `envFile`로 `.env`를 읽고, `requires`로 시작 전에 도구 버전을 확인합니다(`.nvmrc`, `global.json`, `mise.toml` 등도 읽으며 아무것도 설치하지 않습니다). `devhub env <service>`와 UI의 "환경 스냅샷"은 서비스의 실제 cwd, 환경 변수(민감한 값은 마스킹), 도구 버전을 보여 줍니다.
- HTTPS를 지원하는 내장 리버스 프록시: 경로 접두사 또는 서브도메인으로 서비스를 구분하고, 브라우저 쪽은 HTTP/2이며, 헤더, 경로 재작성, 타임아웃을 설정할 수 있고, 백엔드가 실행 중이 아니면 설명 페이지를 보여 줍니다. 인증서는 Let's Encrypt(DNS-01, 자동 발급·갱신)를 권장하며, 도메인이 없으면 DuckDNS, 있으면 Cloudflare를 쓰고 macOS와 Windows에서는 sudo가 필요 없습니다(DNS 제공업체 token은 관리 화면의 "설정"에서 직접 입력하며, 에이전트는 요구하지도 다루지도 않습니다). 오프라인이거나 회사 네트워크가 외부 접속을 막을 때는 devhub가 직접 만드는 로컬 CA(루트 CA를 한 번만 신뢰하게 합니다)나 직접 준비한 인증서 파일을 씁니다. `proxy.host`를 설정하지 않으면 프록시는 꺼지고 나머지 기능은 그대로 동작합니다. 비교는 [HTTPS reverse proxy](docs/en/https-proxy.md#recommended-order)(영어)를 보세요.
- 새 worktree 자동 초기화: 새 worktree에서 서비스를 처음 시작할 때 devhub가 메인 checkout에서 git이 무시하는 설정 파일을 복사하고 `node_modules`를 링크하거나 설치합니다. 선택 사항인 `run`으로, 복사할 수 없는 로컬 전용 설정(예를 들어 `skip-worktree`로 수정 내용을 숨긴 추적 파일)을 위한 명령도 실행할 수 있습니다. 헤더의 "worktree 초기화" 페이지에서는 프로젝트별 설정(복사 목록, 의존성 처리 방식)과 이를 덮어쓰는 서비스를 보고 편집할 수 있고, 서비스 편집기에서 서비스 하나만 설정할 수도 있습니다. "추천 채우기"는 각 서비스의 `cwd`와 `envFile`로 추정합니다(경로만 보고 내용은 읽지 않습니다). 서비스 하나에만 해당하는 설정은 서비스 단위로 들어가고, 프로젝트 단위에는 여러 서비스가 공유하는 것만 들어갑니다.

  ![worktree 초기화 페이지](docs/images/en/worktree-init-panel.png)
- 정시 재시작: 서비스에 `restartAt`(예: `["04:00", "13:30"]`, 서버 로컬 시간)을 설정하면 매일 자동으로 재시작합니다. 라이선스가 매일 만료되는 개발 서버에 편리합니다. 실행 중인 서비스만 재시작하고, 에이전트가 예약한 서비스는 건너뛰며, 지나간 시각은 보충하지 않습니다. 결과는 활동 기록과 서비스 로그에 남고, 서비스 행에 다음 재시작이 표시되며, UI, CLI(`devhub service restart-at`), MCP 모두로 설정할 수 있습니다.

  ![다음 재시작을 보여 주는 서비스 행](docs/images/en/restart-at-row.png)
- 브라우저 알림: 탭이 백그라운드에 있을 때 서비스의 예기치 않은 중지, 시작／빌드 실패, 상태 점검 결과 변화, 스택 준비 완료, 새 버전 등을 시스템 알림으로 알려 줍니다("더보기" 메뉴에서 켜고 항목을 고를 수 있으며 의존성은 늘지 않습니다).
- 에이전트를 위한 CLI와 plugin: Claude Code, Codex, Antigravity가 (CLI나 MCP로) 직접 서비스를 재시작할 수 있고, 작업은 감사 로그에 남습니다. 서비스 설정의 env 값은 기본적으로 에이전트에게 마스킹됩니다(원본은 `--reveal`로 표시). 관리 API는 token을 선택적으로 쓸 수 있고(`devhub server token on`), 프록시 도메인의 `/devhub/` 입구는 끌 수 있습니다(`devhub server proxy-admin off`). 둘 다 기본값은 꺼짐입니다.

## 빠른 시작

요구 사항: Node.js 20 이상. macOS, Linux 또는 Windows 10／11.

**권장: 에이전트를 통해 사용합니다. plugin을 설치하며 clone은 필요 없습니다.** plugin에는 서버, CLI, skill이 모두 들어 있습니다.

1. 설치:

   ```sh
   # Claude Code
   claude plugin marketplace add vantist/DevHub
   claude plugin install devhub@devhub

   # Codex
   codex plugin marketplace add vantist/DevHub
   codex plugin add devhub@devhub
   ```

   Antigravity: `agy plugin install https://github.com/vantist/DevHub`. 자세한 내용은 [Using devhub with agents](docs/en/agents.md#install-as-an-agent-plugin)(영어)를 보세요. 옛 소스(사내 GitLab)에서 설치했다면 [옛 소스에서 옮기기](#옛-소스에서-옮기기)를 보세요.

   업데이트는 [업데이트](#업데이트)를 보세요.

2. 서버 시작:

   ```sh
   devhub server start
   ```

   <http://127.0.0.1:4999>를 엽니다. 처음 시작하면 설정 파일이 만들어지므로 [Installation and first-time setup](docs/en/getting-started.md)(영어)에 따라 서비스를 추가하세요. 기본적으로는 수동으로만 시작할 수 있습니다. 에이전트 세션이 시작될 때 자동으로 시작하려면 [agents.md](docs/en/agents.md#starting-the-server-and-autostart)(영어)를 보세요.

**대안(devhub 자체를 개발할 때): clone해서 바로 실행합니다.**

```sh
git clone https://github.com/vantist/DevHub.git devhub
cd devhub
npm ci
node devhub.mjs
```

## 업데이트

```sh
# Claude Code: 재시작 후 적용(또는 Claude Code 안에서 /devhub:update 실행)
claude plugin marketplace update devhub && claude plugin update devhub@devhub

# Codex: 시작할 때 자동으로도 업그레이드됩니다
codex plugin marketplace upgrade devhub && codex plugin add devhub@devhub

# Antigravity: 다시 설치
agy plugin install https://github.com/vantist/DevHub

# git clone
git pull

# devhub가 이미 실행 중이면 새 버전으로 전환합니다
devhub server restart   # 코어가 바뀌었을 때만 필요(업데이트 알림에 나옵니다). 관리 중인 서비스에는 영향이 없습니다
```

- **자동 업데이트**: Claude Code에서는 기본적으로 꺼져 있습니다. `/devhub:update`나 `devhub plugin autoupdate on`을 실행하면 켜집니다. plugin 버전 번호로 판단하므로 버전이 올라가지 않았다면 아무것도 업데이트되지 않으며, 백그라운드 업데이트가 실패해도 알림은 없습니다.
- **재시작 없는 업데이트**: UI, CLI, MCP, 훅, skill 업데이트는 devhub 서버를 재시작할 필요가 없습니다. 서버가 UI를 즉시 바꿔 끼우므로 페이지를 새로고침하면 충분합니다. 재시작이 필요한 것은 코어 변경뿐이며(`devhub server restart`), 재시작해도 관리 중인 프로세스와 컨테이너는 멈추지 않습니다. 알림에는 "재시작 불필요" 또는 "devhub 서버를 재시작해야 합니다(서비스에는 영향이 없습니다)"라고 나오며, 업데이트에 설정 파일 형식 변환이 포함되면 설정이 자동으로 변환된다는 점(먼저 백업합니다)도 알려 줍니다.
- **새 버전 확인**: SessionStart 훅과 관리 화면 헤더의 "새 버전 x.y.z" 알약이 모두 알려 줍니다. 알리기만 하고 업데이트하지는 않습니다. 네트워크는 한 시간에 한 번까지만 씁니다. 수동으로 확인하려면 `devhub plugin check`를 실행하고, 끄려면 `DEVHUB_NO_UPDATE_CHECK=1`을 설정하세요.

"서버 재시작 필요" 알약의 팝오버에는 "devhub 서버 지금 재시작" 버튼도 있어서, 페이지 안에서 확인하면 devhub 서버만 재시작하고(관리 중인 서비스에는 영향이 없습니다) 새 서버가 준비되면 페이지가 자동으로 새로고침됩니다.

실행 중인 버전(`v0.12.1`)은 devhub 제목 옆에 항상 표시되며, 그 팝오버에는 설치된 버전, 코어 버전, 해당 버전의 Release 페이지와 변경 기록 링크가 나옵니다. "새 버전"과 "서버 재시작 필요" 알약의 팝오버에는 실행 중인 버전부터 새 버전까지 각 버전의 변경점이 나열됩니다(CHANGELOG 기준. 최신 버전은 펼쳐져 있고 전문을 열 수도 있으며, 긴 내용은 블록 안에서 스크롤됩니다). 전체 변경 기록 링크도 있고 `devhub plugin check`도 요약을 출력합니다.

![업데이트 내용이 있는 새 버전 알약](docs/images/en/update-pill.png)

![헤더의 버전 태그](docs/images/en/version-tag.png)

자세한 내용은 [Automatic updates](docs/en/agents.md#automatic-updates)와 [Does an update need a restart?](docs/en/agents.md#does-an-update-need-a-restart)(모두 영어)를 보세요.

### 옛 소스에서 옮기기

0.6.x까지는 plugin을 사내 GitLab에서 설치했는데, 그곳은 더 이상 업데이트되지 않습니다(0.6.x의 버전 확인은 새 릴리스에 닿지 못해 알림도 나오지 않습니다). 그곳에서 설치했다면 GitHub로 바꾸세요. 설정, 서비스, 감사 로그(모두 `~/.config/devhub` 아래)에는 영향이 없습니다:

```sh
# Claude Code: 재시작 후 적용
claude plugin marketplace remove devhub
claude plugin marketplace add vantist/DevHub
claude plugin install devhub@devhub

# Codex
codex plugin marketplace remove devhub
codex plugin marketplace add vantist/DevHub
codex plugin add devhub@devhub

# Antigravity: 다시 설치하면 됩니다
agy plugin install https://github.com/vantist/DevHub
```

0.7.0부터는 marketplace가 `vantist/DevHub`가 아닌 소스로 등록되어 있으면 `devhub plugin check`와 SessionStart 훅이 이 명령들을 보여 줍니다.

## 문서

문서는 영어판(번체 중국어판도 있습니다)입니다. 관리 화면은 현재 번체 중국어뿐이고 영어판 문서가 버튼 이름을 번역해 둡니다.

| 문서 | 읽을 때 |
|---|---|
| [Installation and first-time setup](docs/en/getting-started.md) | 처음 설치, 설정 파일 위치 확인, Orca 없이 worktree 가져오기 |
| [Configuration reference](docs/en/configuration.md) | `services.json` 필드, prestart, 스택, 의존성과 상태 점검, 준비 상태 모델, envFile과 도구 버전 요구 사항, 컨테이너 종류, 환경 변수 찾아보기 |
| [Using the UI](docs/en/usage.md) | 서비스 매트릭스, 스택, worktree 전환, 로그, 편집기, 활동 기록 사용법 |
| [HTTPS reverse proxy](docs/en/https-proxy.md) | 서비스가 개발 도메인을 공유하고 HTTPS를 쓰게 하기: Let's Encrypt(Cloudflare／DuckDNS), 로컬 자체 서명 CA, 직접 준비한 인증서, 고급 라우팅(서브도메인, 헤더, 타임아웃, HTTP/2), 설정 패널, 회사 프록시 |
| [Podman / Docker containers](docs/en/containers.md) | 데이터베이스 같은 컨테이너를 서비스와 함께 시작하거나 Containerfile／Dockerfile로 빌드하기 |
| [Using devhub with agents](docs/en/agents.md) | Claude Code, Codex, Antigravity가 서비스를 재시작하게 하기: plugin 설치, 서버 명령과 자동 시작, CLI 명령, MCP 서버, exit code, 예약, 관리 API token, 감사 |
| [CLI and UI feature parity](docs/en/cli-parity.md) | UI 기능에 대응하는 CLI 명령과 의도적으로 뺀 것 확인 |
| [Windows](docs/en/windows.md) | Windows에서 실행할 때, IIS가 443을 점유할 때, 중지 동작이 다를 때 |
| [Troubleshooting](docs/en/troubleshooting.md) | 오류나 이상한 동작에 대한 대처를 증상별로 찾아보기 |
| [Development and maintenance](docs/en/development.md) | 코드 변경, 테스트 실행, 파일 구조와 보안 모델 이해, 소개 페이지 배포 |
| [Windows acceptance checklist](docs/en/windows-acceptance.md) | 실제 Windows에서 검증하고 결과 보고하기 |
| [Glossary](docs/en/glossary.md) | 문서를 쓰거나 번역하기 전에 확인할 고정 번역어와 작성 규칙 |

## 라이선스

[MIT](LICENSE)
