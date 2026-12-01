# devhub

[繁體中文](README.md)｜[English](README.en.md)｜[日本語](README.ja.md)｜한국어

[![Release](https://img.shields.io/github/v/release/vantist/DevHub)](https://github.com/vantist/DevHub/releases/latest)
[![test](https://github.com/vantist/DevHub/actions/workflows/test.yml/badge.svg)](https://github.com/vantist/DevHub/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

AI 에이전트가 이끄는 개발을 위한 로컬 개발 도구입니다. Claude Code, Codex, Antigravity가 서비스를 직접 시작·재시작·중지하고 git worktree를 바꾸며, 사람은 부탁만 하면 됩니다.

![devhub](docs/images/en/screenshot.png)

홈페이지: <https://devhub.vantist.dev/ko/> (영어: <https://devhub.vantist.dev/en/>)

> 한국어 문서는 README뿐입니다. 링크된 `docs/`는 영어판(`docs/en/`)이며, 관리 화면은 현재 번체 중국어뿐이고 영어판 문서가 버튼 이름을 번역해 둡니다.

## 무엇을 해결하나

- 에이전트가 코드를 고친 뒤 서비스 재시작과 알맞은 worktree로의 전환까지 스스로 합니다. 창을 바꿔 명령을 입력할 필요가 없습니다.
- 서비스를 예약(claim)하면 다른 에이전트가 바꾸지 못합니다. 모든 조작은 감사 기록에 남습니다.
- 모든 서비스는 내장 HTTPS 리버스 프록시를 통해 하나의 개발 도메인을 함께 씁니다. 웹 UI에서 에이전트가 한 일을 확인하고 직접 조작할 수도 있습니다.

## 설치

요구 사항: Node.js 20 이상. macOS, Linux 또는 Windows 10／11. plugin에는 서버, CLI, skill이 모두 들어 있어 clone이 필요 없습니다.

<details open>
<summary>Claude Code</summary>

```sh
claude plugin marketplace add vantist/DevHub
claude plugin install devhub@devhub
```

</details>

<details>
<summary>Codex</summary>

```sh
codex plugin marketplace add vantist/DevHub
codex plugin add devhub@devhub
```

</details>

<details>
<summary>Antigravity</summary>

```sh
agy plugin install https://github.com/vantist/DevHub
```

</details>

**또는 에이전트에게 아래 문장을 붙여 넣으세요:**

```text
https://github.com/vantist/DevHub/blob/main/docs/en/agents.md#install-as-an-agent-plugin 에 따라 지금 쓰는 에이전트용 devhub plugin을 설치하고, 이어서 devhub server start를 실행한 뒤 관리 화면 URL을 알려 주세요.
```

자세한 내용은 [Using devhub with agents](https://devhub.vantist.dev/docs/ko/agents/#install-as-an-agent-plugin)(영어)를 보세요.

## 빠른 시작

1. 서버 시작: `devhub server start`.
2. <http://127.0.0.1:4999>를 열고 [Installation and first-time setup](https://devhub.vantist.dev/docs/ko/getting-started/)(영어)에 따라 첫 서비스를 추가합니다.
3. 에이전트로 돌아가 이렇게 말하세요:
   - "api 서비스를 재시작해 줘"
   - "web을 feature/login worktree로 바꿔서 시작해 줘"
   - "db 서비스를 예약해서 다른 세션이 바꾸지 못하게 해 줘"

기본적으로는 서버를 수동으로만 시작할 수 있습니다. 에이전트 세션이 시작될 때 자동으로 시작하려면 [Starting the server and autostart](https://devhub.vantist.dev/docs/ko/agents/#starting-the-server-and-autostart)(영어)를 보세요.

## 기능

| 기능 | 설명 |
|---|---|
| 서비스 매트릭스와 스택 | 원클릭 시작·중지, 의존성 그래프에 따른 병렬 시작, 서비스별 worktree, Podman／Docker 컨테이너([Using the UI](https://devhub.vantist.dev/docs/ko/usage/#service-matrix), [containers](https://devhub.vantist.dev/docs/ko/containers/)) |
| 의존성과 상태 점검 | `dependsOn`이 시작 순서를 정하고 `healthcheck`가 healthy／unhealthy를 계속 보여 줍니다([자세히](https://devhub.vantist.dev/docs/ko/configuration/#dependencies-and-health-checks)) |
| 재현 가능한 실행 환경 | `envFile`, 도구 버전 점검, 환경 스냅샷. 민감한 값은 가려집니다([자세히](https://devhub.vantist.dev/docs/ko/configuration/#reproducible-runtime-environment)) |
| HTTPS 리버스 프록시 | 경로 접두사 또는 서브도메인으로 개발 도메인 하나를 공유. Let's Encrypt 자동 발급·갱신 또는 로컬 CA([자세히](https://devhub.vantist.dev/docs/ko/https-proxy/#recommended-order)) |
| 새 worktree 자동 초기화 | 처음 시작할 때 git이 무시하는 설정 파일을 복사하고 `node_modules`를 링크하거나 설치합니다([자세히](https://devhub.vantist.dev/docs/ko/configuration/#worktree-initialization)) |
| 정시 재시작 | `restartAt`으로 매일 자동 재시작합니다. 라이선스가 매일 만료되는 개발 서버에 편리합니다([자세히](https://devhub.vantist.dev/docs/ko/configuration/#scheduled-restart)) |
| 브라우저 알림 | 예기치 않은 중지, 빌드 실패, 상태 변화, 새 버전을 시스템 알림으로 알려 줍니다([자세히](https://devhub.vantist.dev/docs/ko/usage/#browser-notifications)) |
| 에이전트용 CLI와 plugin | CLI, MCP, skill, 감사 기록, env 값은 기본적으로 가림, 선택형 관리 API token([자세히](https://devhub.vantist.dev/docs/ko/agents/)) |
| 4개 언어 UI | 繁體中文, English, 日本語, 한국어. 헤더에서 바로 전환합니다([자세히](https://devhub.vantist.dev/docs/ko/usage/#header)) |

![서비스 상태](docs/images/en/health-status.png)

![worktree 초기화 페이지](docs/images/en/worktree-init-panel.png)

## 업데이트

Claude Code에서는 `/devhub:update`로 자동 업데이트를 켭니다. 다른 에이전트와 수동 업데이트 명령은 [Automatic updates](https://devhub.vantist.dev/docs/ko/agents/#automatic-updates)(영어)를 보세요. 재시작이 필요한 것은 코어가 바뀐 경우뿐이며 업데이트 알림이 명시합니다. 관리 중인 서비스는 영향을 받지 않습니다. 자세히는 [Does an update need a restart?](https://devhub.vantist.dev/docs/ko/agents/#does-an-update-need-a-restart)(영어)를 보세요. 옛 소스(0.6.x 이전의 사내 GitLab)에서 설치했다면 [Migrating from the old source](https://devhub.vantist.dev/docs/ko/agents/#migrating-from-the-old-source)(영어)를 보세요.

## 문서

문서는 영어판(번체 중국어판도 있습니다)입니다. 관리 화면은 현재 번체 중국어뿐이고 영어판 문서가 버튼 이름을 번역해 둡니다.

| 문서 | 읽을 때 |
|---|---|
| [Installation and first-time setup](https://devhub.vantist.dev/docs/ko/getting-started/) | 처음 설치, 설정 파일 위치 확인, Orca 없이 worktree 가져오기 |
| [Configuration reference](https://devhub.vantist.dev/docs/ko/configuration/) | `services.json` 필드, prestart, 스택, 의존성과 상태 점검, 준비 상태 모델, envFile과 도구 버전 요구 사항, 컨테이너 종류, 환경 변수 찾아보기 |
| [Using the UI](https://devhub.vantist.dev/docs/ko/usage/) | 서비스 매트릭스, 스택, worktree 전환, 로그, 편집기, 활동 기록 사용법 |
| [HTTPS reverse proxy](https://devhub.vantist.dev/docs/ko/https-proxy/) | 서비스가 개발 도메인을 공유하고 HTTPS를 쓰게 하기: Let's Encrypt(Cloudflare／DuckDNS), 로컬 자체 서명 CA, 직접 준비한 인증서, 고급 라우팅(서브도메인, 헤더, 타임아웃, HTTP/2), 설정 패널, 회사 프록시 |
| [Podman / Docker containers](https://devhub.vantist.dev/docs/ko/containers/) | 데이터베이스 같은 컨테이너를 서비스와 함께 시작하거나 Containerfile／Dockerfile로 빌드하기 |
| [Using devhub with agents](https://devhub.vantist.dev/docs/ko/agents/) | Claude Code, Codex, Antigravity가 서비스를 재시작하게 하기: plugin 설치, 서버 명령과 자동 시작, CLI 명령, MCP 서버, exit code, 예약, 관리 API token, 감사 |
| [CLI and UI feature parity](https://devhub.vantist.dev/docs/ko/cli-parity/) | UI 기능에 대응하는 CLI 명령과 의도적으로 뺀 것 확인 |
| [Windows](https://devhub.vantist.dev/docs/ko/windows/) | Windows에서 실행할 때, IIS가 443을 점유할 때, 중지 동작이 다를 때 |
| [Troubleshooting](https://devhub.vantist.dev/docs/ko/troubleshooting/) | 오류나 이상한 동작에 대한 대처를 증상별로 찾아보기 |
| [Development and maintenance](https://devhub.vantist.dev/docs/ko/development/) | 코드 변경, 테스트 실행, 파일 구조와 보안 모델 이해, 소개 페이지 배포 |
| [Windows acceptance checklist](https://devhub.vantist.dev/docs/ko/windows-acceptance/) | 실제 Windows에서 검증하고 결과 보고하기 |
| [Glossary](https://devhub.vantist.dev/docs/ko/glossary/) | 문서를 쓰거나 번역하기 전에 확인할 고정 번역어와 작성 규칙 |

## 개발

devhub 자체를 개발할 때는 clone해서 바로 실행합니다. [Development and maintenance](https://devhub.vantist.dev/docs/ko/development/)(영어)를 보세요:

```sh
git clone https://github.com/vantist/DevHub.git devhub
cd devhub
npm ci
node devhub.mjs
```

## 라이선스

[MIT](LICENSE)
