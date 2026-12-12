---
title: "설치와 첫 설정"
---

[← README로 돌아가기](../../README.ko.md)｜[문서 목차](README.md)｜[繁體中文](../getting-started.md)｜[English](../en/getting-started.md)

# 설치와 첫 설정

목차: [요구 사항](#요구-사항)・[설치와 시작](#설치와-시작)・[server 명령으로 관리하기](#server-명령으로-관리하기)・[설정 파일 위치](#설정-파일-위치)・[repo 목록과 worktree 소스](#repo-목록과-worktree-소스)・[443과 80 바인딩](#443과-80-바인딩)

## 요구 사항

| 항목 | 설명 |
|---|---|
| Node.js | 20 이상. 회사 프록시를 거치는 외부 연결(`HTTPS_PROXY`)에는 **Node 22.21 이상(또는 24.5 이상)** 이 필요합니다. [https-proxy.md](https-proxy.md#회사-프록시)를 참고하세요. CLI의 `--no-wait`와 `--no-claim`은 `util.parseArgs`의 `allowNegative`를 사용하므로 Node 20.16 이상(또는 22.4 이상)이 필요합니다 |
| 운영 체제 | macOS, Linux(`lsof`, `ps`, `sh` 필요). Windows 10／11에서는 네이티브로 실행됩니다(WSL 불필요, [windows.md](windows.md) 참고). Windows에서 devhub는 내장된 `netstat`, `tasklist`, `taskkill`, `icacls`를 사용합니다 |
| Orca CLI | **선택**. worktree는 항상 `git worktree list`로 가져오며 Orca 없이도 모두 동작합니다. Orca가 있으면(`PATH`의 `orca`, 또는 `ORCA_CLI_COMMAND`로 지정) `orca worktree list`와 `orca repo list`로 프로젝트 이름을 보완합니다. devhub가 아직 아는 repo가 없을 때도 관리 UI는 열리고 설정을 편집할 수 있으며, 헤더의 "worktree 소스" 알약이 주황색이 되어 이유와 해결 방법이 담긴 팝오버가 열립니다(닫을 수 있는 알림 카드도 뜹니다). 다만 서비스는 시작할 수 없습니다([아래 참고](#repo-목록과-worktree-소스)) |
| glab | 선택. GitLab에서 프로젝트 표시 이름을 조회하는 데 사용합니다. 없거나 조회에 실패하면 devhub는 origin의 경로 이름으로 대체합니다 |
| 도메인과 DNS 공급자 | HTTPS 프록시를 쓸 때만 필요합니다. 도메인이 없으면 무료 DuckDNS, Cloudflare에 도메인이 있으면 Cloudflare를 씁니다. 로컬 CA는 오프라인이거나 회사 네트워크가 외부 접속을 막을 때만 사용하세요. 순서와 비교는 [https-proxy.md](https-proxy.md#권장-순서)를 참고하세요. `proxy.host`를 설정하지 않으면 프록시는 꺼지고 나머지 기능은 평소처럼 동작하며 `http://127.0.0.1:4999`도 계속 사용할 수 있습니다 |

런타임 의존성은 `acme-client` 하나뿐이고 나머지는 모두 Node에 내장되어 있습니다.

## 설치와 시작

두 가지 방법 중 하나를 고르세요. devhub를 쓰기만 한다면 A, devhub 자체를 수정한다면 B를 고릅니다.

### A. plugin을 설치한 뒤 시작하기(권장, clone 불필요)

plugin은 devhub의 완전한 사본(서버, CLI, skill)입니다. 가장 빠른 방법은 `npx @vantist/devhub install`입니다. PATH에서 찾은 Claude Code, Codex, Antigravity에 공식 plugin 설치 명령을 실행합니다(`--dry-run`은 명령만 보여 줌). 수동 설치와 각 명령은 [agents.md](agents.md#agent-plugin으로-설치하기)를 참고하세요. Orca에서는 [Orca plugin](agents.md#orca-plugin)을 설치해 상태 표시줄에서 시작할 수도 있습니다. 그 뒤에는 어느 디렉터리에서든 다음과 같이 실행합니다.

```sh
devhub server start      # 전역 devhub가 없으면 plugin 안의 CLI를 쓰세요: node "<plugin 디렉터리>/bin/devhub.mjs" server start
```

`server start`는 먼저 서버를 설정 디렉터리의 `runtime/<버전>-<짧은 해시>/`로 복사한 다음(다음 절 참고) 그 사본에서 백그라운드로 시작합니다. plugin 디렉터리에 `node_modules`가 없으면 사본 안에서 `npm ci --omit=dev`를 실행합니다(네트워크 필요). 관리 API가 응답하면 반환됩니다. devhub가 이미 실행 중이면 위치와 버전을 알려 주고 두 번째 인스턴스는 시작하지 않습니다. 기본은 수동 시작이며, agent 세션이 시작될 때 자동으로 시작하려면 [agents.md](agents.md#서버-시작과-자동-시작)를 참고하세요.

### B. clone해서 직접 실행하기(devhub 자체를 수정할 때)

```sh
git clone <repo-url> devhub
cd devhub
npm ci
node devhub.mjs
```

### 두 방법 모두

- 관리 UI: <http://127.0.0.1:4999>(localhost에만 바인딩).
- `proxy.host`를 설정하고 HTTPS가 준비되면 `https://<내 도메인>/devhub/`로도 접속할 수 있습니다.
- **대체 진입점**: 443 바인딩에 실패하거나(port 사용 중, 권한 부족) 인증서 발급에 실패해도 `http://127.0.0.1:4999`는 동작합니다. 헤더의 Proxy 알약이 "Proxy 문제"로 바뀌며, 열면 원인과 "다시 바인딩"이 나옵니다.

## server 명령으로 관리하기

`devhub server`는 "이 CLI가 있는 디렉터리에서 시작한 서버"를 관리합니다. 컴퓨터 한 대에는 인스턴스가 하나만 있습니다(관리 API port와 `server.json`으로 결정). 따라서 Claude Code, Codex, Antigravity가 각자 plugin 사본을 가지고 있어도 실행되는 서버는 하나뿐입니다.

| 명령 | 설명 |
|---|---|
| `devhub server start` | 백그라운드(detached)로 시작하고 출력을 설정 디렉터리의 `server.log`에 기록합니다. 이미 실행 중이면 sourceRoot, runtimeRoot, 버전을 알려 줍니다. `--no-copy`를 쓰면 복사를 건너뛰고 이 디렉터리에서 바로 실행합니다 |
| `devhub server status` | 실행 중인지, pid, sourceRoot(plugin／clone), runtimeRoot(사본), 버전, 가동 시간을 표시합니다. 소스 버전이 실행 중인 것보다 새롭거나 내용이 바뀌었거나 CLI가 다른 디렉터리로 옮겨졌다면 재시작을 권합니다. 실행 중이 아니면 exit 4로 종료합니다 |
| `devhub server restart` | 중지한 뒤 "이" CLI가 있는 디렉터리에서 사본을 다시 만들어 시작합니다. 코어가 바뀐 경우에만 필요합니다(업데이트 알림과 `server status`가 알려 줍니다. UI나 CLI만 바뀐 업데이트에는 필요 없습니다). 관리 중인 서비스는 영향을 받지 않습니다 |
| `devhub server stop` | devhub 자체만 중지합니다. 관리하는 서비스는 devhub 프로세스에서 분리되어 있으므로 계속 실행됩니다 |
| `devhub server autostart [on\|off]` | agent 세션이 시작될 때의 자동 시작을 켜거나 끕니다. 기본은 꺼짐입니다 |
| `devhub server restore [on\|off]` | [시작 시 서비스 복원](usage.md#시작-시-서비스-복원)(재부팅이나 프로세스 종료 후)을 켜거나 끕니다. 기본은 꺼짐. 인자가 없으면 결과를 표시 |
| `devhub server token [on\|off\|regenerate\|url]` | 관리 API의 선택적 token(기본은 꺼짐). `url`은 웹 로그인 URL을 출력합니다. [development.md](development.md#관리-api-token선택)를 참고하세요 |
| `devhub server proxy-admin [on\|off]` | 프록시 도메인의 `/devhub/` 관리 UI 진입점. 기본은 켜짐이며, 끄면 404를 반환하고 127.0.0.1만 남습니다 |

- 관리 API port의 기본값은 4999이며 `DEVHUB_URL`로 설정할 수 있습니다(다른 port와 443／80에는 `DEVHUB_PORT`, `DEVHUB_HTTPS_PORT`, `DEVHUB_HTTP_PORT`를 씁니다. [configuration.md](configuration.md#환경-변수) 참고).
- 443／80 바인딩에 실패하면 `start`가 이유를 표시하지만 관리 API는 시작된 것으로 칩니다.
- 4999를 devhub가 아닌 프로세스가 점유하고 있으면 `start`／`stop`／`status`는 명시적인 오류(exit 6)를 보고하며 그 프로세스를 절대 중지하지 않습니다. 식별은 `/api/server`가 `devhub:true`를 반환하는지에 따릅니다. 타임아웃과 연결 오류는 다시 시도합니다(합계 약 3초). 그래도 응답이 없으면 리스너의 pid가 `server.json`과 일치하거나 그 명령줄이 런타임 또는 소스 디렉터리의 `devhub.mjs`를 실행하고 있을 때 devhub로 간주합니다. 둘 다 아니라면 port가 사용 중이라고 잘못 보고하는 대신 exit 7 "확인할 수 없음(방금 시작되었을 수 있음)"으로 종료합니다. cwd는 고려하지 않습니다.
- `stop`은 `server.json`에 기록된 인스턴스만 처리합니다. clone에서 `node devhub.mjs`로 직접 시작한 인스턴스에는 기록이 없으므로 `status`는 pid와 함께 "server 명령으로 시작되지 않음"이라고 표시하고 `stop`은 거부합니다. 직접 종료하세요.
- plugin 디렉터리의 경우 상태(`state.json`, 로그)는 설정 디렉터리의 `state/`에 있으므로 plugin 버전이 바뀌어도 `restart`는 이미 실행 중인 서비스에 다시 연결됩니다. clone은 계속 `<clone>/.devhub/`를 사용합니다.

### 서버는 세션에도 plugin 디렉터리에도 묶이지 않음

- **세션에 묶이지 않음**: `server start`는 detached로 시작하므로(POSIX에서는 별도 세션) agent 세션을 끝내거나 터미널을 닫아도 서버는 멈추지 않습니다. 중지하려면 `devhub server stop`을 쓰세요. Windows는 [windows.md](windows.md#서버와-agent-세션의-관계)를 참고하세요.
- **plugin／clone 디렉터리에 묶이지 않음**: 실행 중인 서버는 자신의 루트에서 계속 파일(`src/ui/index.html`, `src/ui/tokens.css`, 프런트엔드 `.mjs` 파일, 아이콘, 인증서 갱신 때의 `acme-client`)을 읽습니다. plugin을 업데이트하면 Claude Code가 14일 뒤 이전 디렉터리를 삭제합니다. 그래서 `server start`는 먼저 아래 위치로 복사한 다음 시작합니다.

  | 플랫폼 | 위치 |
  |---|---|
  | macOS／Linux | `~/.config/devhub/runtime/<버전>-<짧은 해시>/` |
  | Windows | `%APPDATA%\devhub\runtime\<버전>-<짧은 해시>\` |

  사본에는 루트의 `devhub.mjs`, `src/`, `config/`, `package.json`, `node_modules`가 들어 있고 test, docs, site, .git은 제외됩니다. 해시가 같으면 다시 복사하지 않고 재사용합니다. 복사는 임시 폴더에서 끝낸 뒤 이름을 바꾸므로 반쯤 복사된 사본이 시작되는 일은 없습니다. 이전 사본은 사용 중인 것과 바로 앞의 것만 남깁니다.
- **`devhub server restart`는 코어가 바뀐 plugin 업데이트에만 필요**: 실행 중인 서버는 여전히 이전 사본이며 `devhub server status`와 세션 시작 시의 힌트가 알려 줍니다. UI나 CLI만 바뀐 업데이트에는 재시작이 필요 없습니다. [업데이트 후 재시작이 필요한가요?](agents.md#업데이트-후-재시작이-필요한가요)를 참고하세요.
- **devhub 자체를 수정할 때**: clone 안에서 `node devhub.mjs`를 실행하면 사본이 만들어지지 않습니다. `devhub server start --no-copy`도 그 디렉터리에서 바로 실행합니다.

## 설정 파일 위치

개인 설정은 repo에 두지 않습니다. 기본값은 `~/.config/devhub/services.json`(Windows는 `%APPDATA%\devhub\services.json`)이며 환경 변수 `DEVHUB_CONFIG`로 다른 경로를 지정할 수 있습니다. 인증서, 감사 로그, claim, token 파일, server 명령의 파일도 모두 같은 디렉터리에 있습니다(`certs/`, `audit.jsonl`, `claims.json`, `cf.env`, `server.json`, `server.log`).

처음 시작할 때 설정 파일이 없으면 devhub는 repo의 `config/services.example.json`을 그 위치로 복사하고(디렉터리는 700, 파일은 600. Windows에서는 `icacls`로 현재 사용자만 접근하도록 제한) UI 상단에 안내를 표시합니다. 먼저 직접 만들 수도 있습니다.

```sh
mkdir -p ~/.config/devhub
cp services.example.json ~/.config/devhub/services.json
```

이후의 모든 변경(UI에서의 편집 포함)은 이 파일에 다시 기록됩니다. 임시 파일과 이름 변경을 이용한 원자적 쓰기입니다. 필드는 [configuration.md](configuration.md)를 참고하세요.

## repo 목록과 worktree 소스

worktree는 항상 `git worktree list --porcelain`으로 가져오며, Orca는 이름만 보완합니다. devhub는 다음 소스에서 repo를 알아내며, 같은 경로는 한 번만 표시합니다.

| 소스 | 내용 |
|---|---|
| 설정의 `repos` | 계속 유지되는 이름 붙은 repo 목록(이름 → 메인 checkout 경로). 이름은 서비스의 `repo` 필드입니다 |
| 자동 발견 | 에이전트가 worktree에서 devhub를 호출하면(`claim`, `start`, `status` 등) 그 repo를 폴더 이름으로 기록합니다. 서비스가 선택했거나 실행 중인 worktree도 서비스의 `repo` 이름으로 기록합니다. devhub 상태 디렉터리에만 저장됩니다 |
| Orca(선택) | 프로젝트 이름과 Orca가 아는 worktree를 보완합니다. Claude Code, Codex 등이 git으로 만든 worktree는 git에서 가져오며, Orca에서 보관한 것은 표시하지 않습니다 |

```jsonc
{
  "repos": {
    "my-app": "~/code/my-app",
    "my-api": "~/code/my-api"
  }
}
```

repo를 목록에 저장하려면 관리 UI의 “⋯” → “repo 목록”을 열거나(자동 발견한 repo에서 “목록에 저장”을 누르거나 repo 안 아무 디렉터리의 경로를 입력), `devhub repo add [경로] [--name 이름]`(MCP `devhub_repo add`)을 실행하세요. `devhub repo list`는 각 repo의 소스와 현재 디렉터리의 repo가 저장되었는지를 보여 줍니다.

![repo 목록](../images/en/repo-list.png)

git 결과는 `.git`이 바뀔 때까지(worktree 추가·삭제, 브랜치 전환, worktree 디렉터리 삭제) 캐시되므로 매번 git을 실행하지 않습니다. “worktree 새로고침”과 `devhub worktrees --refresh`는 캐시를 건너뜁니다. worktree는 `git worktree add`로 추가하면 30초 안에 나타납니다. git 소스에는 Orca의 “보관됨” 개념이 없으므로 worktree는 `git worktree prune` 뒤에야 사라집니다. 헤더의 “worktree 소스” 알약이 어느 소스를 쓰고 있는지 알려 줍니다(초록색 “worktree: git”은 오류가 아닙니다. Orca를 쓰며 문제가 없으면 표시되지 않습니다).

devhub가 아직 아는 repo가 하나도 없을 때(Orca도 `repos`도 없고 에이전트도 아직 호출하지 않았을 때) 알약이 주황색이 됩니다. 열면 이유와 해결 방법이 나옵니다. 처음에는 닫을 수 있는 알림 카드도 나타납니다(브라우저별로 기억되며 이유가 바뀌면 다시 표시됩니다). Windows에서는 cmd의 "내부 또는 외부 명령으로 인식되지 않습니다" 메시지(어느 언어든)를 `orca`가 없는 것으로 처리하며, devhub는 cmd의 문구 대신 자체적으로 현지화한 설명을 표시합니다.

![worktree 소스 알약과 그 설명](../images/en/worktree-source.png)

## 443과 80 바인딩

sudo가 필요한지는 운영 체제에만 달려 있고 인증서 모드(DuckDNS, Cloudflare, 로컬 CA)와는 무관합니다. macOS와 Windows는 필요 없고 Linux는 아래 설정 중 하나가 한 번 필요합니다. 인증서 모드 비교는 [https-proxy.md](https-proxy.md#권장-순서)를 참고하세요.

**macOS**: 일반 사용자도 "모든 인터페이스"에서는 낮은 port에 바인딩할 수 있지만 127.0.0.1에만 바인딩하는 것은 안 됩니다. 그래서 devhub는 모든 인터페이스에서 대기하고 로컬이 아닌 출처는 연결 계층에서 거부합니다. sudo는 필요 없습니다.

**Linux**: 일반 사용자는 보통 1024 미만 port에 바인딩할 수 없습니다. 다음 중 하나로 해결하세요. `sudo setcap cap_net_bind_service=+ep $(which node)`(이 node에만 권한 부여) 또는 `sudo sysctl net.ipv4.ip_unprivileged_port_start=80`(시스템 전체에서 완화하며 재부팅하면 사라집니다. 영구 적용하려면 `/etc/sysctl.d/`에 넣으세요). 또는 `DEVHUB_HTTPS_PORT`／`DEVHUB_HTTP_PORT`로 높은 port를 쓸 수 있습니다. sudo는 필요 없지만 URL에 port가 들어갑니다(예: `https://<내 도메인>:8443/`). 바인딩에 실패하면 UI의 Proxy 알약과 `devhub proxy status` 모두 이 두 가지 방법을 보여 줍니다.

**Windows**: [windows.md](windows.md)를 참고하세요.
