# devhub

[繁體中文](README.md)｜[English](README.en.md)｜[日本語](README.ja.md)｜한국어

[![Release](https://img.shields.io/github/v/release/vantist/DevHub)](https://github.com/vantist/DevHub/releases/latest)
[![test](https://github.com/vantist/DevHub/actions/workflows/test.yml/badge.svg)](https://github.com/vantist/DevHub/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

AI 에이전트가 이끄는 개발을 위한 로컬 개발 도구입니다. Claude Code, Codex, Antigravity가 서비스를 직접 시작·재시작·중지하고 git worktree를 바꾸며, 사람은 부탁만 하면 됩니다.

![devhub](docs/images/en/screenshot.png)

홈페이지: <https://devhub.vantist.dev/ko/> (영어: <https://devhub.vantist.dev/en/>)

## 무엇을 해결하나

- 에이전트가 코드를 고친 뒤 서비스 재시작과 알맞은 worktree로의 전환까지 스스로 합니다. 창을 바꿔 명령을 입력할 필요가 없습니다.
- 서비스 예약(claim)에는 이유가 필수입니다. 만료 전까지 다른 에이전트가 바꾸지 못하고, 무엇을 하는지, 언제 끝나는지도 알 수 있습니다. 모든 조작은 감사 기록에 남습니다.
- 워크스페이스 잠금: 의존하는 worktree를 `git worktree lock`으로 잠가 정리할 때 삭제되지 않게 합니다. UI, CLI, MCP에서 다룰 수 있고 서비스 스크립트에 고정된 경로도 알려 줍니다.
- 모든 서비스는 내장 HTTPS 리버스 프록시를 통해 하나의 개발 도메인을 함께 씁니다. 웹 UI에서 에이전트가 한 일을 확인하고 직접 조작할 수도 있습니다.

## 설치

요구 사항: Node.js 20 이상. macOS, Linux 또는 Windows 10／11. plugin에는 서버, CLI, skill이 모두 들어 있어 clone이 필요 없습니다.

**한 줄 설치**(설치된 agent 자동 감지):

```sh
npx @vantist/devhub install
```

PATH에서 찾은 `claude`, `codex`, `agy` 각각에 아래 공식 명령을 실행하며 설정 파일은 전혀 수정하지 않습니다. `--claude`／`--codex`／`--agy`로 대상 agent를 지정하고, `--dry-run`은 명령만 보여 주며, `update`, `uninstall`은 업데이트와 제거를 실행합니다. 직접 실행할 수도 있습니다:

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

<details>
<summary>Orca</summary>

[Orca](https://github.com/stablyai/orca)에 설치하면 사이드바에서 서비스, Proxy, 알림, 시스템 상태를 보고 서비스 시작·중지·재시작은 사이드바에서 바로 실행하고 그 밖의 요청은 클릭 한 번으로 agent에게 넘기며, 상태 표시줄에서 devhub를 시작·중지합니다. MCP도 포함됩니다([자세히](https://devhub.vantist.dev/ko/docs/agents/#orca-plugin)).

```sh
orca plugin install vantist/DevHub
```

</details>

**또는 에이전트에게 아래 문장을 붙여 넣으세요:**

```text
https://github.com/vantist/DevHub/blob/main/docs/ko/agents.md#agent-plugin으로-설치하기 에 따라 지금 쓰는 에이전트용 devhub plugin을 설치하고, 이어서 devhub server start를 실행한 뒤 관리 화면 URL을 알려 주세요.
```

하나를 설치하면 관리 UI에 아직 설치하지 않은 agent가 표시되며 "설치"를 누르면 됩니다([설명](https://devhub.vantist.dev/docs/ko/agents/#관리-ui에서-plugin-설치하기)).

자세한 내용은 [agent에서 사용하기](https://devhub.vantist.dev/docs/ko/agents/#agent-plugin으로-설치하기)를 보세요.

## 빠른 시작

1. 서버 시작: `devhub server start`.
2. <http://127.0.0.1:4999>를 열고 [설치와 첫 설정](https://devhub.vantist.dev/docs/ko/getting-started/)에 따라 첫 서비스를 추가합니다.
3. 에이전트로 돌아가 이렇게 말하세요:
   - "api 서비스를 재시작해 줘"
   - "web을 feature/login worktree로 바꿔서 시작해 줘"
   - "db 서비스를 예약해서 다른 세션이 바꾸지 못하게 해 줘"

기본적으로는 서버를 수동으로만 시작할 수 있습니다. 에이전트 세션이 시작될 때 자동으로 시작하려면 [서버 시작과 자동 시작](https://devhub.vantist.dev/docs/ko/agents/#서버-시작과-자동-시작)를 보세요.

## 기능

| 기능 | 설명 |
|---|---|
| 서비스 매트릭스와 스택 | 원클릭 시작·중지, 의존성 그래프에 따른 병렬 시작, 서비스별 worktree, Podman／Docker 컨테이너([Using the UI](https://devhub.vantist.dev/docs/ko/usage/#서비스-매트릭스), [containers](https://devhub.vantist.dev/docs/ko/containers/)) |
| worktree 한눈에 보기 | 브랜치 전체 이름이 프로젝트 이름 아래에 표시되고, 클릭하면 그 프로젝트의 worktree만 커밋하지 않은 변경, agent 예약, 마지막 커밋 시각과 함께 보여 줍니다([자세히](https://devhub.vantist.dev/docs/ko/usage/#worktree)) |
| 의존성과 상태 점검 | `dependsOn`이 시작 순서를 정하고 `healthcheck`가 healthy／unhealthy를 계속 보여 줍니다([자세히](https://devhub.vantist.dev/docs/ko/configuration/#의존성과-상태-점검)) |
| 재현 가능한 실행 환경 | `envFile`, 도구 버전 점검, 환경 스냅샷. 민감한 값은 가려집니다([자세히](https://devhub.vantist.dev/docs/ko/configuration/#재현-가능한-실행-환경)) |
| HTTPS 리버스 프록시 | 경로 접두사 또는 서브도메인으로 개발 도메인 하나를 공유. Let's Encrypt 자동 발급·갱신 또는 로컬 CA([자세히](https://devhub.vantist.dev/docs/ko/https-proxy/#권장-순서)) |
| 여러 도메인과 port | `proxy.domains`로 관련 없는 도메인에 각자 인증서를 주고 분리하며, 서비스의 `listen`으로 HTTPS port를 추가하고 `upstreamHost`로 `[::1]`에만 바인딩하는 백엔드에 전달합니다. 운영 환경과 같은 FQDN／port 분기를 로컬에서 재현합니다([자세히](https://devhub.vantist.dev/docs/ko/https-proxy/#추가-도메인)) |
| 새 worktree 자동 초기화 | 처음 시작할 때 git이 무시하는 설정 파일을 복사하고 `node_modules`를 링크하거나 설치합니다([자세히](https://devhub.vantist.dev/docs/ko/configuration/#worktree-초기화)) |
| 정시 재시작 | `restartAt`으로 매일 자동 재시작합니다. 라이선스가 매일 만료되는 개발 서버에 편리합니다([자세히](https://devhub.vantist.dev/docs/ko/configuration/#정시-재시작)) |
| 시작 시 복원 | 선택(기본값 꺼짐): devhub가 시작될 때 중지하지 않았는데 프로세스가 사라진 서비스를 원래 worktree에서 시작하고(재부팅이든 프로세스 종료든), 필요하면 컨테이너 엔진도 시작합니다([자세히](https://devhub.vantist.dev/docs/ko/usage/#시작-시-서비스-복원)) |
| 브라우저 알림 | 예기치 않은 중지, 빌드 실패, 상태 변화, 새 버전을 시스템 알림으로 알려 줍니다([자세히](https://devhub.vantist.dev/docs/ko/usage/#브라우저-알림)) |
| 에이전트용 CLI와 plugin | CLI, MCP, skill, 감사 기록, env 값은 기본적으로 가림, 선택형 관리 API token([자세히](https://devhub.vantist.dev/docs/ko/agents/)) |
| AI 제안(기본값 꺼짐) | 오른쪽 아래나 서비스 옆의 ✦로 대화 패널을 열고 이어서 질문할 수 있습니다. 로컬의 Claude Code, Codex, Antigravity가 변경을 제안합니다. diff를 확인하고 "적용"을 눌러야만 저장합니다. 켜려면 동의가 필요합니다([자세히](https://devhub.vantist.dev/docs/ko/usage/#ai-제안)) |
| 4개 언어 UI | 繁體中文, English, 日本語, 한국어. 헤더에서 바로 전환합니다([자세히](https://devhub.vantist.dev/docs/ko/usage/#헤더)) |
| 라이트／다크 화면 모드 | 시스템, 라이트, 다크 중에서 선택. 기본값은 OS를 따르며 헤더에서 바로 전환하고 선택은 브라우저별로 저장됩니다([자세히](https://devhub.vantist.dev/docs/ko/usage/#헤더)) |

<details>
<summary>전달 전용 라우트 편집기</summary>

전달 전용 라우트는 여러 도메인에서 업스트림을 공유합니다. 다른 서비스는 `env`에서 이 URL을 참조할 수 있습니다. [전달 전용 라우트 편집기](https://devhub.vantist.dev/docs/en/https-proxy/#forward-only-routes)

![전달 전용 라우트 편집기](site/img/en/forward-route-editor.png)

</details>

![worktree 전환 메뉴](docs/images/en/worktree-switcher.png)

![서비스 상태](docs/images/en/health-status.png)

![Proxy 인증서와 리스너 상태](docs/images/en/proxy-status.png)

![worktree 초기화 페이지](docs/images/en/worktree-init-panel.png)

![AI 제안 대화 패널](docs/images/en/ai-suggest.png)

![시작 시 복원 알림](docs/images/en/restore-after-reboot.png)

## 업데이트

Claude Code에서는 `/devhub:update`로 자동 업데이트를 켭니다. 다른 에이전트와 수동 업데이트 명령은 [자동 업데이트](https://devhub.vantist.dev/docs/ko/agents/#자동-업데이트)를 보세요. 재시작이 필요한 것은 코어가 바뀐 경우뿐이며 업데이트 알림이 명시합니다. 관리 중인 서비스는 영향을 받지 않습니다. 자세히는 [업데이트 후 재시작이 필요한가요?](https://devhub.vantist.dev/docs/ko/agents/#업데이트-후-재시작이-필요한가요)를 보세요. 옛 소스(0.6.x 이전의 사내 GitLab)에서 설치했다면 [Migrating from the old source](https://devhub.vantist.dev/docs/ko/agents/#이전-소스에서-마이그레이션)를 보세요.

## 문서

관리 UI는 번체 중국어, 영어, 일본어, 한국어를 지원합니다. 문서에서는 버튼 이름을 관리 UI의 한국어 표시에 맞춥니다.

| 문서 | 언제 보나요 |
|---|---|
| [설치와 첫 설정](https://devhub.vantist.dev/docs/ko/getting-started/) | 처음 설치할 때, 설정 파일 위치를 찾을 때, repo 목록과 worktree 소스 |
| [설정 레퍼런스](https://devhub.vantist.dev/docs/ko/configuration/) | `services.json` 필드, prestart, 스택, 의존성과 상태 점검, 준비 상태 모델, envFile과 도구 버전 요구 사항, 컨테이너 kind, 환경 변수를 찾아볼 때 |
| [UI 사용 안내](https://devhub.vantist.dev/docs/ko/usage/) | 서비스 매트릭스, 스택, worktree 전환, 로그, 편집기, 활동 기록의 사용법을 익힐 때 |
| [HTTPS 리버스 프록시](https://devhub.vantist.dev/docs/ko/https-proxy/) | 여러 서비스가 개발용 도메인과 HTTPS를 함께 쓰게 할 때: Let's Encrypt(Cloudflare／DuckDNS), 로컬 자체 서명 CA, 직접 준비한 인증서, 고급 라우팅(서브도메인, 다른 도메인, 추가 port, 헤더, 타임아웃, HTTP/2), 설정 패널, 회사 프록시 |
| [Podman / Docker 컨테이너](https://devhub.vantist.dev/docs/ko/containers/) | 데이터베이스 같은 컨테이너를 서비스와 함께 시작하거나 Containerfile／Dockerfile로 빌드할 때 |
| [agent에서 사용하기](https://devhub.vantist.dev/docs/ko/agents/) | Claude Code, Codex, Antigravity가 서비스를 재시작하게 할 때: plugin 설치, 서버 명령과 자동 시작, CLI 명령, MCP 서버, 종료 코드, claim, 관리 API token, 감사 |
| [CLI와 UI 기능 대응](https://devhub.vantist.dev/docs/ko/cli-parity/) | UI의 어떤 기능이 어느 CLI 명령에 대응하는지, 의도적으로 제외된 것은 무엇인지 찾을 때 |
| [제한 사항](https://devhub.vantist.dev/docs/ko/limitations/) | devhub를 고르기 전에 하지 않는 일과 알려진 제한 사항을 확인할 때 |
| [Windows](https://devhub.vantist.dev/docs/ko/windows/) | Windows에서 실행할 때, IIS가 443을 점유할 때, 중지 동작이 다를 때 |
| [문제 해결](https://devhub.vantist.dev/docs/ko/troubleshooting/) | 오류나 이상 동작이 생겼을 때 증상별로 해결 방법을 찾을 때 |
| [개발과 유지보수](https://devhub.vantist.dev/docs/ko/development/) | 코드를 수정하거나 테스트를 실행할 때, 파일 구조와 보안 모델을 이해할 때, 소개 페이지를 배포할 때 |
| [Windows 인수 체크리스트](https://devhub.vantist.dev/docs/ko/windows-acceptance/) | 실제 Windows에서 검증하고 결과를 보고할 때 |
| [용어집](https://devhub.vantist.dev/docs/ko/glossary/) | 문서를 쓰거나 번역하기 전에 고정 번역어와 작성 규칙을 확인할 때 |

## 개발

devhub 자체를 개발할 때는 clone해서 바로 실행합니다. [개발과 유지보수](https://devhub.vantist.dev/docs/ko/development/)를 보세요:

```sh
git clone https://github.com/vantist/DevHub.git devhub
cd devhub
npm ci
node devhub.mjs
```

## 라이선스

[MIT](LICENSE)
