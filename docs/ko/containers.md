---
title: "Podman / Docker 컨테이너"
---

[← README로 돌아가기](../../README.ko.md)｜[문서 목차](README.md)｜[繁體中文](../containers.md)｜[English](../en/containers.md)

# Podman / Docker 컨테이너

컨테이너에서 실행되는 서비스(예: PostgreSQL)를 프로세스 서비스와 함께 관리할 수 있습니다. 모든 작업은 엔진의 CLI(`podman start`, `stop -t`, `kill`, `inspect`, `logs -f`, `compose -p … up -d`)로 실행하며, 명령은 항상 인자 배열이고 셸을 거치지 않으며 의존성도 늘어나지 않습니다.

![컨테이너 서비스 추가: 위에 필수 필드, 아래에 접힌 빌드와 컨테이너 매개변수](../images/en/container-editor.png)

목차: [설정](#설정)・[Containerfile로 빌드하기](#containerfile로-빌드하기)・[동작](#동작)・[제한 사항](#제한-사항)

## 설정

서비스의 `kind`는 `container` 또는 `compose`이고 엔진 기본값은 `podman`입니다. Docker를 쓰려면 최상위에 `"containerEngine": "docker"`를 설정합니다. 필드(`container`, `project`, `composeFile`, `readyCmd`, `image`, `createArgs`)와 예시는 [configuration.md](configuration.md#컨테이너-서비스)를 참고하세요.

## Containerfile로 빌드하기

서비스에 `build`를 설정하면 devhub가 이미지를 빌드하고 컨테이너를 만듭니다. 설정하지 않으면 위에서 설명한 "기존 컨테이너 또는 이미지" 모드가 적용됩니다.

```jsonc
"web": { "kind": "container", "container": "my-web", "repo": "my-app", "build": "./web", "port": 8080 }
```

- **최소 구성**: `"build": "./web"`. devhub는 컨텍스트에서 `Containerfile`을 먼저, 그다음 `Dockerfile`을 찾습니다. 경로는 선택한 worktree 기준 상대 경로이므로 worktree를 전환하면 해당 worktree의 내용으로 빌드합니다. 전체 형식과 `ports`, `environment`, `volumes`는 [configuration.md](configuration.md#컨테이너-서비스)를 참고하세요.
- **빌드 시점**: 시작할 때 컨텍스트 내용과 `file`, `args`, `target`의 해시를 계산해 이미지 레이블 `devhub.build-hash`와 비교합니다. 같으면 건너뛰고, 다르거나 이미지가 없을 때만 빌드합니다. 내용이란 파일 내용을 뜻하며(수정 시각은 무시), `<file>.dockerignore`, `.containerignore`, `.dockerignore`를 따릅니다(빌드 파일 자체는 항상 포함). `.git`은 제외됩니다. 컨텍스트가 20000개 파일 또는 1 GB를 넘으면 즉시 오류가 나므로 `.dockerignore`를 추가하세요(예: `node_modules` 제외).
- **다시 빌드**: 서비스 행의 "다시 빌드" 또는 `devhub rebuild <service>`(`devhub start／restart --rebuild`)는 항상 이미지를 다시 빌드합니다. 서비스가 실행 중이면 UI가 재시작할지 묻습니다. `--restart`를 쓸 때만 이전 컨테이너를 중지하고 새 이미지의 컨테이너로 교체하며, 그렇지 않으면 빌드만 하고 다음 시작 때 교체됩니다.
- **로그**: 빌드 출력은 서비스의 로그 파일에 기록되고, 로그 패널에는 빌드 중과 빌드 실패 후에 이 로그가 표시됩니다. 빌드가 성공해 컨테이너가 실행되면 컨테이너 자체의 로그가 표시됩니다. 실패하면 서비스가 시작되지 않고 오류와 로그에 이유가 나옵니다. `restart`와 "다시 빌드 후 재시작" 모두 먼저 빌드하며, 실패하면 이전 컨테이너가 계속 실행됩니다.
- **타임아웃과 취소**: 빌드 한 번은 20분으로 제한됩니다. 빌드 중에 "중지"(`devhub stop`)를 누르면 빌드가 종료되고, 그 시작은 "빌드 취소됨"으로 끝나며 컨테이너는 만들어지지 않습니다.
- **컨테이너 삭제와 재생성**: devhub가 만드는 컨테이너에는 `devhub.managed`, `devhub.service`, `devhub.hash`(이미지 ID와 모든 실행 매개변수의 해시) 레이블이 붙습니다. 시작할 때 컨테이너가 중지된 상태이고 해시가 현재 값과 다를 때(이미지를 다시 빌드했거나, `ports`／`environment`／`volumes`／`createArgs`를 바꿨거나, 다른 worktree의 상대 볼륨이 된 경우)만 `-f`와 `-v` 없이 `rm`한 뒤 다시 만들므로 볼륨은 건드리지 않습니다. **처리하는 것은 같은 서비스에 속한, 이 레이블이 붙은 컨테이너뿐**입니다. 같은 이름의 사용자 컨테이너(레이블 없음)는 이유를 설명하며 항상 거부하고 삭제하지 않습니다.
- **엔진**: `containerEngine`을 따릅니다(기본은 podman, Docker는 `"containerEngine": "docker"` 설정). podman machine이 실행 중이 아니면 먼저 자동으로 시작합니다.

## 동작

- **상태**: `ps -a`로 모든 컨테이너를 한 번에 가져옵니다(2초 캐시). 컨테이너가 실행 중이어도 port, 상태 점검 또는 `healthcheck`(`readyCmd` 포함)가 아직 통과하지 않았다면 "시작 중"으로 표시됩니다. compose는 멤버별로 묶어 `n/m running`으로 요약합니다(일부만 실행 중일 때 버튼은 "나머지 시작"). 상태 열에는 컨테이너 아이콘이 붙고, 가동 시간은 컨테이너의 `StartedAt`에서 가져옵니다.
- **준비 상태**: port가 있으면 port를 기다립니다. 이미지에 상태 점검(healthcheck)이 있으면 healthy를 기다립니다. `healthcheck`를 설정했다면(`exec`는 컨테이너 안에서 실행, `http`／`tcp`는 호스트에서 공개된 port로 연결) 이것이 통과하기를 기다립니다. 타임아웃은 `stackTimeoutSec`를 따릅니다. 예전 `readyCmd` 필드는 `healthcheck.exec`의 별칭입니다. 동작과 상태의 의미는 [configuration.md](configuration.md#준비-상태-모델)를 참고하세요.
- **중지**: `stop -t <stopTimeoutSec>`이며 중지하는 동안 카운트다운이 표시됩니다. "강제 중지"는 `kill`을 씁니다. 재시작은 중지한 뒤 시작합니다. compose는 `up -d`와 `stop`만 수행합니다.
- **스택**: 컨테이너도 스택에 참여해 `dependsOn` 그래프를 따라 시작할 수 있습니다(`dependsOn`이 없는 멤버는 함께 시작). 상태 계산, "모두 재시작", 충돌 보호도 지원합니다(컨테이너에는 worktree 구분이 없으므로 worktree는 비교하지 않습니다).
- **podman machine**: 헤더의 Podman 알약에 machine 상태가 표시되고 시작과 중지를 할 수 있습니다. machine이 실행 중이 아닐 때 컨테이너를 시작하면 devhub가 먼저 `podman machine start`를 자동으로 실행하고 엔진을 기다리며, 실패하면 중단하고 이유를 표시합니다. machine을 중지하기 전에는 페이지 안에서 확인을 요청하고 함께 중지될 컨테이너를 나열합니다. machine 개념이 없는 Linux나 Docker에서는 이 버튼들이 숨겨집니다.
- **로그**: `podman logs -f --tail 200`(compose는 `podman compose logs -f`)을 도킹된 로그로 연결합니다. 컨테이너가 중지되면 스트림이 끝나고, 다시 열면 이어서 표시됩니다.
- **기존 컨테이너에서 가져오기**: 새 서비스에서 "컨테이너"를 고른 뒤 "기존 컨테이너에서 가져오기"를 누르면 `podman ps -a` 목록이 나옵니다. 하나를 고르면 이름, 이미지, port가 채워집니다.
- **CLI와 활동 기록**: `devhub status／start／stop／restart／logs`가 컨테이너 서비스를 지원합니다(status에 종류 열이 추가되고 컨테이너에는 worktree와 pid가 표시되지 않습니다). 컨테이너 작업과 machine 시작／중지(`machine.start`／`machine.stop`)는 모두 활동 기록에 남습니다.
- **삭제하지 않음**: devhub는 사용자의 컨테이너나 볼륨을 삭제하지 않으며 `compose down`도 제공하지 않습니다. 유일한 예외는 [Containerfile로 빌드하기](#containerfile로-빌드하기)에서 devhub가 직접 만든 오래된 컨테이너(devhub 레이블이 붙은 것)만 지우는 경우입니다. UI의 "삭제"는 설정 항목만 지우며 이미지나 컨테이너는 지우지 않습니다.

## 컨테이너 엔진이 꺼져 있을 때

컨테이너나 compose 서비스를 시작할 때 devhub는 먼저 엔진을 시작합니다.

| 엔진 | 방법 | 대기 상한 |
|---|---|---|
| podman(macOS, Windows) | `podman machine start` | 3분 |
| Docker(macOS) | Docker Desktop 또는 OrbStack 열기(현재 docker context 기준) | 3분 |
| Docker(Windows) | `docker desktop start` | 3분 |
| Docker(Linux) | `systemctl --user start docker-desktop`. 시스템 dockerd는 sudo가 필요하므로 직접 시작하세요 | 3분 |

시작할 수 없거나 시간이 초과되면 엔진 문제임을 알리며 시작에 실패합니다. `DOCKER_HOST`가 원격(`tcp://`, `ssh://`)이면 로컬 앱을 열지 않습니다.

## 제한 사항

빌드: `secrets`, `ssh`, `cache_from`, 멀티 플랫폼 같은 고급 `build` 필드는 지원하지 않습니다(필요하면 직접 빌드한 뒤 `image`를 쓰세요). 서비스를 중지해도 컨테이너는 자동으로 삭제되지 않습니다(재생성은 다음 시작 때만 일어납니다). 스택 재시작은 중지한 뒤 시작하므로 빌드가 실패하면 이전 컨테이너는 이미 중지된 상태입니다. 엔진은 `containerEngine` 설정으로만 선택되며 podman이 없어도 Docker로 대체되지 않습니다. devhub가 빌드한 이미지는 자동으로 정리되지 않으므로 `podman image prune`을 직접 실행하세요.

Docker 엔진은 컨테이너 시작 시각을 알려 주지 않으므로 가동 시간 열이 비어 있습니다. compose의 일회성 컨테이너(초기화 작업처럼 끝나면 종료되는 것)도 멤버로 집계되어 프로젝트가 "일부 실행 중"으로 표시될 수 있습니다. `createArgs`는 존재하지 않는 컨테이너를 만들 때만 사용되므로 나중에 바꾸려면 엔진에서 직접 처리하세요. Windows(WSL 백엔드)의 `podman machine`은 [windows.md](windows.md)를 참고하세요.
