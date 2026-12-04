---
title: "Windows"
---

[← README로 돌아가기](../../README.ko.md)｜[문서 목차](README.md)｜[繁體中文](../windows.md)｜[English](../en/windows.md)

# Windows

devhub는 Windows 10／11에서 네이티브로 실행됩니다. WSL은 필요하지 않습니다.

> 실제 Windows에서의 검증은 아직 끝나지 않았습니다. Windows용 분기는 목(mock)으로 테스트한 상태(출력 파싱, 명령 인자, 경로)이므로 먼저 작은 범위에서 사용해 보고 동작 세부 사항을 알려 주세요. 단계별 인수 확인과 보고 형식은 [windows-acceptance.md](windows-acceptance.md)를 참고하세요.

목차: [요구 사항](#요구-사항)・[설치와 시작](#설치와-시작)・[Claude 데스크톱 앱만 있는 컴퓨터](#claude-데스크톱-앱만-있는-컴퓨터)・[설정 파일 위치](#설정-파일-위치)・[repo 목록과 worktree 소스](#repo-목록과-worktree-소스)・[443과 80, 방화벽](#443과-80-방화벽)・[hosts 파일](#hosts-파일)・[IIS가 443과 80을 점유할 때](#iis가-443과-80을-점유할-때)・[서버와 agent 세션의 관계](#서버와-agent-세션의-관계)・[정상 종료의 한계](#정상-종료의-한계)・[알려진 차이점](#알려진-차이점)

## 요구 사항

- Node.js: 버전 요구 사항은 다른 플랫폼과 같습니다. [getting-started.md](getting-started.md#요구-사항)를 참고하세요(회사 프록시를 거쳐 연결하려면 22.21 이상 또는 24.5 이상이 필요합니다. [https-proxy.md](https-proxy.md#회사-프록시) 참고).
- Git(`git`이 `PATH`에 있어야 합니다. `repos`로 worktree를 가져오는 것도, 원격 저장소를 읽는 것도 git에 의존합니다).
- 선택: [Podman Desktop](https://podman-desktop.io/)(컨테이너 서비스용. `podman machine`은 WSL 백엔드를 쓰므로 먼저 WSL2를 활성화하세요). Docker를 쓰려면 `"containerEngine": "docker"`를 설정합니다. [containers.md](containers.md)를 참고하세요.
- 선택: Orca. 없으면 `repos`를 사용합니다(아래 참고).

## 설치와 시작

PowerShell과 cmd 모두 사용할 수 있습니다.

```powershell
git clone <repo-url> devhub
cd devhub
npm ci
node devhub.mjs
npm link        # 선택: devhub 명령을 설치합니다(devhub.cmd가 만들어져 cmd／PowerShell에서 devhub를 입력할 수 있습니다)
```

`http://127.0.0.1:4999`를 엽니다. 서비스의 `cmd`는 `cmd.exe /d /s /c`로 실행되므로 cmd 문법으로 작성하세요(예: `npm run dev`, `set PORT=3000 && node server.js`).

## Claude 데스크톱 앱만 있는 컴퓨터

Node.js를 따로 설치하지 않았다면 PATH에 `node`, `devhub`, `claude` 명령이 없습니다(Claude 데스크톱 앱에 포함된 런타임은 PATH에 없습니다). devhub는 이 명령들이 있다고 가정하지 않습니다.

- **서버 자체의 재시작**(관리 UI의 "지금 devhub 서버 재시작")은 항상 실행 중인 node의 절대 경로(`process.execPath`)와 plugin 디렉터리의 `bin\devhub.mjs` 절대 경로를 쓰며, node의 디렉터리를 PATH에 추가합니다. 재시작이 실패하면(예: 의존성을 설치해야 하는데 npm이 없는 경우) UI가 이유(`server.log`에서 가져옴)를 표시하고 "재시작 중" 잠금을 풀어 다시 시도할 수 있게 합니다. 감사 로그에도 실패한 `server.restart`가 이유와 함께 기록됩니다.
- **의존성 설치**: `npm`이 `PATH`에 없으면 node 옆에 함께 있는 `npm-cli.js`를 사용합니다. 둘 다 없으면 이유와 대안(npm이 있는 컴퓨터에서 해당 디렉터리에 `npm ci --omit=dev` 실행)을 메시지로 안내합니다.
- **agent에게 devhub 조작을 맡길 때**: MCP 도구를 우선하세요(예: `devhub_server {action: "restart", confirm: true}`). CLI의 경우 SessionStart 힌트가 바로 실행할 수 있는 절대 경로 형태를 출력합니다: `"<node.exe의 절대 경로>" "<plugin 디렉터리>\bin\devhub.mjs" <명령>`(plugin 디렉터리는 보통 `%USERPROFILE%\.claude\plugins\cache\devhub\devhub\<버전>` 아래입니다).
- **plugin 업데이트**: `claude` 명령이 없으면 새 버전 알림이 `claude plugin ...`을 요구하는 대신 Claude 앱의 `/plugin` 화면에서 마켓플레이스와 plugin을 업데이트하라고 agent에게 알려 줍니다.

## 설정 파일 위치

`%APPDATA%\devhub\services.json`입니다. 인증서, 감사 로그, claim, token 파일도 같은 디렉터리에 있으며 `DEVHUB_CONFIG`로 바꿀 수 있습니다. 이 디렉터리와 token 파일은 `icacls`로 현재 사용자만 접근하도록 제한됩니다. 실패하면 경고만 표시하고 멈추지 않으므로 권한은 직접 확인하세요. 경로 비교(worktree, `--here`)는 대소문자와 드라이브 문자의 대소문자를 구분하지 않습니다.

## repo 목록과 worktree 소스

worktree는 `git worktree list --porcelain`으로 가져오며, 에이전트가 호출한 repo는 자동으로 발견됩니다. 계속 유지되는 이름 붙은 목록이 필요하면 각 프로젝트의 메인 checkout을 설정에 추가하세요(또는 `devhub repo add`):

```jsonc
{
  "repos": {
    "my-app": "C:\\Users\\me\\code\\my-app",
    "my-api": "C:\\Users\\me\\code\\my-api"
  }
}
```

일반 규칙은 [getting-started.md](getting-started.md#repo-목록과-worktree-소스)를 참고하세요.

## 443과 80, 방화벽

Windows에서는 일반 사용자도 관리자 권한 없이 443／80에 바인딩할 수 있습니다. Windows의 devhub는 `127.0.0.1`에만 바인딩하므로(LAN에 노출되지 않음) 보통 방화벽 확인 창이 나타나지 않습니다. 나타나면 "취소"를 선택하거나 개인 네트워크만 허용해도 됩니다. 외부를 향해 대기하는 것이 없기 때문입니다.

## hosts 파일

사용자 지정 도메인(DuckDNS의 `<name>.duckdns.org` 등)이 `127.0.0.1`로 해석되면 공유기, 회사 DNS, 보안 소프트웨어의 DNS 리바인딩 보호에 차단될 수 있습니다. 설정 패널의 "연결 테스트"는 먼저 공개 DNS를 조회해 원인을 구분합니다. **hosts를 수정해야 하는 경우는 공개 DNS가 이미 `127.0.0.1`을 알려 주는데도 이 컴퓨터에서 계속 해석에 실패하고, 로컬 DNS의 네거티브 캐시도 아닐 때뿐**입니다(네거티브 캐시라면 만료를 기다리거나 `ipconfig /flushdns`를 실행하세요). 공개 DNS에 A 레코드가 없으면 devhub가 DuckDNS를 자동으로 설정하므로 hosts를 수정할 필요가 없습니다.

Windows의 hosts 파일은 `C:\Windows\System32\drivers\etc\hosts`이며 **관리자 권한으로 편집해야 합니다**(시작 메뉴에서 메모장 검색 → 마우스 오른쪽 버튼 "관리자 권한으로 실행" → 파일 → 열기, 파일 형식은 "모든 파일"). `127.0.0.1 <name>.duckdns.org` 줄을 추가하고 저장합니다. macOS／Linux에서는 `/etc/hosts`이며 `sudo`로 편집합니다. 이후 devhub를 재시작할 필요는 없습니다.

## IIS가 443과 80을 점유할 때

Windows에서 흔한 점유자는 `System`(PID 4, HTTP.sys), `svchost`, IIS의 `w3wp`입니다. Proxy 알약에 원인과 해결 방법이 명확히 표시됩니다. devhub는 IIS를 자동으로 중지하지도, 이런 시스템 프로세스를 인수하지도 않습니다. 다음 중 하나를 선택하세요.

1. 관리자 권한으로 IIS를 중지합니다: `net stop w3svc`(영구적으로 끄려면 "서비스"에서 World Wide Web Publishing Service를 수동 또는 사용 안 함으로 설정).
2. IIS 사이트의 바인딩을 다른 port로 옮깁니다.
3. `netsh http show servicestate`와 `netsh http show urlacl`로 해당 port를 등록한 주체를 찾은 뒤 처리 방법을 정합니다.

`DEVHUB_HTTPS_PORT`／`DEVHUB_HTTP_PORT`로 피할 수도 있습니다.

## 서버와 agent 세션의 관계

Windows에서 자식 프로세스는 기본적으로 부모의 Job Object 안에 머뭅니다. agent가 kill-on-job-close Job을 만들었다면 세션이 끝날 때 Job 안의 모든 프로세스가 종료됩니다. Windows에서 Node의 `detached: true`는 "콘솔에 연결하지 않음, 새 프로세스 그룹"만 뜻하며, Job을 벗어날 수 있는지는 Job이 breakaway를 허용하는지에 달려 있어 확실하지 않습니다.

그래서 Windows의 `devhub server start`는 WMI로 서버를 생성합니다: `powershell -NoProfile -EncodedCommand`(`Invoke-CimMethod -ClassName Win32_Process -MethodName Create`). WMI로 만든 프로세스는 부모가 WmiPrvSE 서비스가 되며 호출한 쪽의 Job에 속하지 않습니다. 선택하지 않은 방법: `Start-Process`는 같은 Job에 남습니다. `schtasks`는 작업을 만들고 정리해야 하며 권한이 필요할 수 있습니다. `wmic`는 최신 Windows에서 제거되었습니다.

- WMI로 만든 프로세스는 환경 변수를 상속하지 않으므로 명령줄에서 허용 목록(`PATH` 같은 시스템 변수와 모든 `DEVHUB_*`)을 `set`으로 전달하고 출력은 `>>`로 `server.log`에 덧붙입니다. `%`, `^`, `&` 같은 cmd.exe 특수 문자가 들어 있는 값은 안전하게 이스케이프할 수 없습니다.
- PowerShell이나 WMI를 사용할 수 없거나 인자가 안전하지 않으면 일반 detached spawn으로 대체합니다(`server.log`에 이유가 한 줄 기록됩니다). 이 경우 서버가 agent의 Job과 함께 종료될 수 있습니다.
- 인수 확인 절차는 [windows-acceptance.md](windows-acceptance.md#11-서버가-agent-세션의-job-object에서-벗어나-살아남기)를 참고하세요.

## 정상 종료의 한계

Windows에는 SIGTERM이 없습니다. 서비스를 중지할 때 devhub는 먼저 루트 프로세스에 `taskkill /PID <pid> /T`(`/F` 없음, 자식 프로세스 포함)를 실행합니다. 이것은 창이 있는 프로그램에만 통하며, **창이 없는 콘솔 프로그램(대부분의 Node와 .NET 서비스)에는 닿지 않고 Ctrl+C／SIGINT 정리도 일으키지 못합니다**. devhub가 정상 종료를 전달할 수 없다고 판단하면 `stopTimeoutSec` 대기를 건너뛰고 `taskkill /PID <pid> /T /F`로 프로세스 트리를 바로 종료합니다. 따라서 종료 전에 파일을 저장하거나 연결을 닫아야 하는 서비스에는 Windows에서 신뢰할 수 있는 정상 종료 수단이 없습니다(서비스와 devhub가 콘솔을 공유하지 않으므로 `GenerateConsoleCtrlEvent`는 쓰지 않습니다). "강제 중지" 버튼은 항상 `/T /F`입니다. 컨테이너의 `stop -t`는 엔진이 처리하므로 영향을 받지 않습니다.

## 알려진 차이점

- **worktree 초기화의 `node_modules` 링크**는 junction입니다(개발자 모드도 관리자 권한도 필요 없음). 만들기에 실패하면 실제 설치로 대체합니다. [configuration.md](configuration.md#worktree-초기화)를 참고하세요.
- **외부 명령의 출력 인코딩**: cmd.exe와 네이티브 프로그램은 오류 메시지를 시스템의 OEM 코드 페이지(번체 중국어 Windows에서는 CP950)로 출력합니다. devhub는 `chcp`가 알려 주는 코드 페이지(CP950／936／932／949 등 지원)로 디코딩하고, 유효한 UTF-8 출력은 그대로 둡니다. 명령이 없을 때(예: Orca가 설치되지 않음) 헤더와 오류 메시지에는 시스템의 원본 메시지 대신 devhub가 현지화한 안내가 표시됩니다.

서비스 프로세스에는 별도의 프로세스 그룹이 없으며, devhub는 루트 프로세스의 pid를 기록해 프로세스 트리를 처리합니다. 서비스가 스스로 프로세스 트리에서 분리되면(예: `start`가 다른 창을 여는 경우) 중지는 이후에 port 리스너를 종료하는 방법에 의존할 수밖에 없습니다. `stopTimeoutSec`는 Windows에서 정상 종료가 전달된 경우에만 의미가 있습니다.

인수 체크리스트는 [windows-acceptance.md](windows-acceptance.md)를 참고하세요.
