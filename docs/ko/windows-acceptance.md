---
title: "Windows 인수 체크리스트"
---

[← README로 돌아가기](../../README.ko.md)｜[문서 목차](README.md)｜[繁體中文](../windows-acceptance.md)｜[English](../en/windows-acceptance.md)

# Windows 인수 체크리스트

devhub의 Windows 지원은 지금까지 macOS의 목(mock)으로만 테스트되었으며 실제 Windows에서는 검증되지 않았습니다. 단계를 순서대로 따르고 각 단계를 "통과" 또는 "실패와 첨부할 정보"로 보고해 주세요.

보고할 때는 항상 다음을 첨부하세요: Windows 버전(`winver`), 시스템 언어, Node 버전(`node -v`), Git 버전(`git --version`), 사용한 셸(cmd／PowerShell), devhub 커밋(`git rev-parse --short HEAD`). **token, `cf.env`의 내용, 인증서 개인 키는 붙여 넣지 마세요.**

## 실제 Windows에서 아직 검증되지 않은 항목

| 항목 | 위험 |
|---|---|
| 각 언어에서의 `netstat -ano` 출력 | 파싱은 상태 문구가 아니라 "원격 주소가 `:0`"인 것에 의존하지만 열 형식은 실제 컴퓨터에서 확인하지 않았습니다 |
| `tasklist /FI "PID eq n" /FO CSV /NH` | 프로세스 이름 파싱, PID 4에 대해 반환되는 것 |
| `npm`／`dotnet` 프로세스 트리에 대한 `taskkill /PID n /T`(정상)와 `/T /F`(강제) | 트리 전체가 정리되는지, 손자 프로세스가 남지 않는지 |
| 정상 종료의 실제 효과 | 창이 없는 콘솔 프로그램에는 효과가 없을 것으로 예상합니다. 대기가 예상대로 건너뛰어지는지 확인하세요 |
| `icacls`로 설정 디렉터리와 token 파일을 제한 | 결과 권한, 도메인 계정의 사용자 이름 |
| `127.0.0.1:443／80` 바인딩 | HTTP.sys／IIS와 함께일 때의 동작, 방화벽이 확인을 묻는지 |
| 서비스의 `cmd`를 `cmd.exe /d /s /c`로 실행 | 따옴표, `&&`, `set VAR=…` 처리 |
| `.cmd` shim(`orca`, `glab`, `devhub`) | 셸을 통한 실행과 문자 거부 규칙 |
| `podman machine`(WSL 백엔드) | 시작／중지, 컨테이너 로그 스트리밍 |
| 경로 비교 | 드라이브 문자와 경로의 대소문자(worktree, `--here`) |
| WMI(`Invoke-CimMethod Win32_Process Create`)로 `server start`가 agent의 Job Object에서 벗어남 | 세션을 닫은 뒤에도 서버가 살아남는지. 환경 변수가 완전히 전달되는지(11단계 참고) |
| 긴 경로에서 런타임 사본의 복사와 정리 | `%APPDATA%\devhub\runtime\…`이 260자를 넘는 경우, 바이러스 백신이 파일을 잠근 동안의 이름 변경 |
| `git worktree list --porcelain`의 `C:/…` 경로 | `C:\…`로 변환한 뒤 다른 경로와 같게 비교되는지 |

## 인수 단계

### 1. 설치

```powershell
git clone <repo-url> devhub
cd devhub
npm ci
node --test test/platform.test.mjs test/gitworktrees.test.mjs
```

- 예상: 두 파일의 모든 테스트가 통과합니다.
- 참고: `node --test test/` 전체의 다른 테스트는 `/bin/sh`와 `lsof`를 쓰므로 Windows에서는 실패할 것으로 예상되며 조치할 필요가 없습니다.
- 실패 시 보고할 것: 실패한 테스트의 이름과 오류 출력 전체.

### 2. 시작과 설정 디렉터리 권한

```powershell
node devhub.mjs
```

다른 창에서:

```powershell
dir $env:APPDATA\devhub
icacls $env:APPDATA\devhub
```

- 예상: 터미널에 `http://127.0.0.1:4999`가 출력됩니다. `%APPDATA%\devhub\services.json`이 만들어졌습니다. `icacls` 출력에는 내 계정만 나열됩니다(Users, Everyone, 상속된 항목 없음). 브라우저에서 `http://127.0.0.1:4999`를 열면 관리 UI가 표시됩니다.
- 실패 시 보고할 것: 시작 출력(특히 "Warning: unable to use icacls…")과 `icacls` 출력 전체.

### 3. repos(Orca 없이 worktree 가져오기)

`%APPDATA%\devhub\services.json`을 편집해 다음을 추가합니다(경로는 내 repo로 바꾸세요. 여러 worktree가 필요하므로 먼저 `git worktree add ..\my-app-feat -b feat`를 실행해도 됩니다).

```json
"repos": { "my-app": "C:\\Users\\me\\code\\my-app" }
```

헤더에서 "worktree 새로고침"을 누릅니다.

- 예상: Orca가 설치되어 있지 않은 상태에서 헤더의 "worktree 소스" 알약에 초록색 "worktree: git"이 표시됩니다. worktree 전환 메뉴에는 메인 checkout과 다른 worktree의 브랜치 이름이 들어 있습니다. 경로는 `C:\…`로 표시됩니다.
- 변형: `repos` 경로를 존재하지 않는 폴더로 바꿉니다. 그 repo의 오류가 표시되고 다른 repo는 영향을 받지 않아야 합니다.
- 실패 시 보고할 것: 헤더 알림의 전체 텍스트, `git worktree list --porcelain`의 출력, `curl http://127.0.0.1:4999/api/state`의 `worktreeSource`와 `repoErrors`(먼저 다른 민감한 필드를 지워도 됩니다).

### 4. 서비스 시작과 중지

UI에서 서비스를 추가합니다: `repo`로 이전 단계의 프로젝트를 고르고 `cwd`를 `.`로 하고 `cmd`에 고정 port에서 대기하는 명령(예: `npm run dev` 또는 `node -e "require('http').createServer((q,r)=>r.end('ok')).listen(3999)"`)을 설정하고 `port`에 그 port를 설정합니다.

1. "시작"을 누릅니다: port가 실행 중으로 표시되고 로그에 출력이 있어야 합니다.
2. "중지"를 누릅니다: 몇 초 안에 중지되어야 합니다. `netstat -ano | findstr :3999`로 port가 해제되었는지, 작업 관리자에서 node／cmd 프로세스가 남아 있지 않은지 확인합니다. 걸린 시간을 기록하세요.
3. 다시 시작하고 중지를 누른 뒤 카운트다운 중에 "강제 중지"를 누릅니다: 즉시 종료되어야 합니다.

- 예상(정상 종료): 창이 없는 콘솔 프로그램은 `taskkill /T`를 받지 못하므로 devhub는 `stopTimeoutSec` 대기를 건너뛰고 강제로 종료해야 하며 10초보다 훨씬 짧게 걸립니다.
- 실패 시 보고할 것: 걸린 시간, 프로세스가 남아 있는지(`tasklist | findstr node`), devhub 터미널 출력과 서비스 로그.

### 5. worktree 전환

4단계의 서비스에서 다른 worktree를 고르고 "재시작"을 누릅니다.

- 예상: 같은 port에서 새 디렉터리로 시작됩니다. 로그 맨 앞의 `cwd=`가 새 worktree 경로입니다.
- 실패 시 보고할 것: 로그의 처음 5줄과 선택한 경로(대소문자와 슬래시 방향에 유의).

### 6. 외부 점유자 인수

다른 창에서 `node -e "require('http').createServer((q,r)=>r.end('x')).listen(3998)"`을 직접 실행하고 port 3998의 서비스를 추가합니다.

- 예상: 행에 "점유됨"이 표시됩니다. 중지를 누르면 인수하여 port가 해제됩니다.
- 실패 시 보고할 것: `netstat -ano | findstr :3998`과 `tasklist /FI "PID eq <pid>" /FO CSV /NH`의 출력.

### 7. 80／443과 HTTPS

설정에 `proxy.host`와 DNS 공급자를 설정하고([https-proxy.md](https-proxy.md) 참고) devhub를 재시작합니다.

- 예상: Proxy 알약에 "실행 중"이 표시됩니다. 브라우저에서 `https://<host>/devhub/`가 열립니다. 어느 시점에도 Windows 방화벽 확인이 나타나지 않습니다(devhub는 `127.0.0.1`에만 바인딩하므로).
- 실패 시 보고할 것: Proxy 알약 팝오버의 전체 텍스트, `.devhub\proxy.log`의 마지막 20줄(먼저 민감한 데이터가 없는지 확인하세요), 방화벽 확인이 나타났는지 여부.

### 8. IIS／HTTP.sys가 port를 점유함(컴퓨터에 IIS 또는 HTTP.sys가 있는 경우)

- 예상: Proxy 알약에 "Windows 시스템 서비스가 점유 중"이 표시되고 그 문구에 `net stop w3svc`와 `netsh http show servicestate`가 포함되며 devhub는 IIS를 **중지하지 않았습니다**.
- 실패 시 보고할 것: 알약의 전체 텍스트와 `netstat -ano | findstr :443` 및 `netsh http show servicestate`의 출력.

### 9. 컨테이너(Podman Desktop과 WSL2가 있는 경우)

컨테이너 서비스와 compose 서비스를 하나씩 추가합니다([containers.md](containers.md) 참고).

- 예상: 헤더의 Podman 알약에 machine 상태가 표시됩니다. machine이 중지된 상태에서 컨테이너를 시작하면 `podman machine start`가 자동으로 실행됩니다. 컨테이너 시작／중지와 로그 스트리밍이 동작합니다.
- 실패 시 보고할 것: `podman machine list`, `podman info`의 요약, 헤더 알약 팝오버의 전체 텍스트, devhub 터미널 출력.

### 10. CLI

```powershell
npm link
devhub status
devhub worktrees
cd C:\Users\me\code\my-app\src      # 프로젝트 안의 아무 하위 디렉터리
devhub restart --here --reason "PR #60 확인"
```

각각 cmd에서 한 번, PowerShell에서 한 번 실행합니다. 대소문자가 다른 경로로도 `--here`를 한 번 시도하세요(예: `cd c:\users\ME\code\MY-APP`).

- 예상: `devhub` 명령이 실행됩니다(npm이 `devhub.cmd`를 만듭니다). `status`와 `worktrees`가 정상적으로 출력됩니다. `--here`는 경로의 대소문자와 드라이브 문자의 대소문자에 관계없이 속한 worktree를 해석합니다.
- 실패 시 보고할 것: 명령과 전체 출력, `where devhub`와 `npm prefix -g`.

### 11. 서버가 agent 세션의 Job Object에서 벗어나 살아남기

Windows에서 Claude Code는 세션의 프로세스를 Job Object에 넣을 수 있습니다(닫을 때 함께 종료). 그래서 `server start`는 먼저 WMI로 서버 프로세스를 만들고(그 부모는 그 Job에 속하지 않음) 실패할 때만 detached spawn으로 대체합니다.

1. 먼저 다른 devhub를 중지합니다: `devhub server stop`(또는 4999를 점유한 것이 없는지 확인: `netstat -ano | findstr :4999`).
2. Claude Code 세션(devhub plugin 설치됨)에서 `/devhub:start`를 실행하거나 agent에게 `devhub server start --json`을 실행하라고 요청합니다.
3. 시작 방식과 사본을 확인합니다.

   ```powershell
   Get-Content $env:APPDATA\devhub\server.log -Tail 5
   devhub server status
   dir $env:APPDATA\devhub\runtime
   ```

   예상: `server.log`의 끝부분에 `WMI 脫離啟動失敗，改用 detached spawn`이 **없습니다**(로그 문구는 중국어이며 "WMI로 분리해 시작하는 데 실패하여 detached spawn을 쓴다"는 뜻입니다). `status`에 `sourceRoot`(plugin 디렉터리)와 `runtimeRoot`(`%APPDATA%\devhub\runtime\<버전>-<해시>`)가 표시되고 `runtime`에는 버전 폴더가 한두 개뿐입니다.
4. **Claude Code를 완전히 닫고**(새 대화를 시작하는 것이 아니라 창과 프로세스 전체를 종료) 10초 기다린 뒤 새 PowerShell에서 확인합니다.

   ```powershell
   devhub server status
   curl.exe -s -H "X-Devhub: 1" http://127.0.0.1:4999/api/server
   tasklist /FI "IMAGENAME eq node.exe"
   ```

   예상: 서버가 여전히 실행 중입니다(`status`가 닫기 전과 같은 pid로 실행 중이라고 표시하고 `/api/server`가 `sourceRoot`와 `runtimeRoot`가 들어 있는 JSON을 반환).
5. 서버가 관리하는 서비스로도 시도합니다: 서비스를 시작하고 4단계를 반복하여 서비스가 여전히 실행 중인지 확인합니다(서비스는 devhub가 시작한 것이며 세션의 Job과 무관합니다).
6. 정리: `devhub server stop`.

- 대체 경로: 3단계의 로그에 `WMI 脫離啟動失敗…`이 있으면 4단계가 실패할 수 있습니다(서버가 세션과 함께 종료됨). 그 로그 줄의 이유를 보고하세요.
- 실패 시 보고할 것: `server.log`의 마지막 20줄, `devhub server status`의 출력, Claude Code 버전(`claude --version`), 4단계 뒤의 `tasklist` 출력, `powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Select ProcessId,ParentProcessId,CommandLine"`(node의 부모가 Claude Code가 아닌지 확인하기 위해).
