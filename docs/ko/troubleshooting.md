---
title: "문제 해결"
---

[← README로 돌아가기](../../README.ko.md)｜[문서 목차](README.md)｜[繁體中文](../troubleshooting.md)｜[English](../en/troubleshooting.md)

# 문제 해결

증상별로 찾아보세요. 찾을 수 없으면 먼저 헤더 알약의 팝오버, 프록시 로그, 각 서비스의 로그를 확인하세요.

목차: [바인딩과 인증서](#바인딩과-인증서)・[네트워크와 DNS](#네트워크와-dns)・[worktree와 서비스](#worktree와-서비스)・[CLI와 agent](#cli와-agent)・[Windows](#windows)

## 바인딩과 인증서

| 증상 | 해결 방법 |
|---|---|
| 443／80 바인딩에 실패하고 Proxy 알약에 "Proxy 문제"가 표시되며 팝오버에 "이미 사용 중"이라고 나옴 | 먼저 점유자를 확인합니다: `lsof -nP -iTCP:443 -sTCP:LISTEN`. 흔한 원인은 오래된 리버스 프록시(Caddy, nginx)나 다른 devhub입니다. 중지한 뒤 프로세스가 정말 종료되었는지 확인하세요(예를 들어 Caddy는 `stop` 후 graceful shutdown에 들어가 port와 브라우저 연결을 계속 잡고 있을 수 있습니다. `pgrep -l caddy`로 확인하고 필요하면 그 pid를 `kill`하세요). 그런 다음 "다시 바인딩"을 누릅니다. 바인딩에 실패한 동안에도 `http://127.0.0.1:4999`는 사용할 수 있습니다 |
| 인증서 발급에 실패함 | Proxy／인증서 알약의 팝오버와 프록시 로그의 오류를 읽습니다. 흔한 원인: `CLOUDFLARE_API_TOKEN`을 찾을 수 없음(사용자가 관리 UI의 "설정"에서 입력하거나, cf.env 경로와 형식을 확인하세요. agent는 token을 요구하지 않습니다), token 권한 부족(Zone:Read와 DNS:Edit가 필요하며 해당 도메인의 zone을 포함해야 함), 도메인이 그 Cloudflare 계정에 없음, Let's Encrypt 요청 제한. 먼저 `DEVHUB_ACME_ENV=staging`으로 흐름을 검증하고, 동작하면 운영 환경으로 되돌립니다 |
| 브라우저가 인증서를 신뢰할 수 없다고 표시함 | `DEVHUB_ACME_ENV=staging`으로 실행하고 있지 않은지 확인하세요. 브라우저는 staging 인증서를 절대 신뢰하지 않습니다. `tls.mode`가 `local-ca`라면 먼저 루트 CA를 신뢰하도록 해야 합니다: `devhub ca trust`가 명령을 출력합니다. 설치한 뒤에는 **브라우저를 재시작**하세요(Firefox는 자체 인증서 저장소가 있으므로 `ca trust`의 `certutil` 명령을 참고하세요) |
| `local-ca`: "로컬 CA 파일이 불완전함", "만료됨" 또는 "쌍이 맞지 않음" | `~/.config/devhub/ca/`에는 짝이 맞는 `rootCA.pem`과 `rootCA-key.pem`이 모두 있어야 합니다. devhub는 자동으로 다시 만들지 않습니다(이미 설치한 신뢰가 무효화되기 때문입니다). 다시 만들려면 두 파일을 삭제하고 재시작한 뒤 `devhub ca trust`를 다시 실행하세요 |
| `custom`: "인증서가 …를 포함하지 않음", "개인 키가 인증서와 일치하지 않음" 또는 "만료됨" | `tls.certFile`／`tls.keyFile`을 확인하세요. SAN에 `proxy.host`가 포함되어야 하고, 개인 키는 인증서와 일치하며 암호화되지 않아야 합니다. 파일을 교체하면 12시간 안에 핫 리로드되며, 수동으로 갱신할 수도 있습니다 |

## 네트워크와 DNS

| 증상 | 해결 방법 |
|---|---|
| 브라우저에서 `dev.example.com`／`<name>.duckdns.org`에 접속할 수 없음(127.0.0.1로 해석되는 공개 이름이 차단됨) | 먼저 설정 패널에서 "연결 테스트"를 누르세요. 공개 DNS를 조회해 원인을 구분합니다. **공개 DNS에 A 레코드가 없거나 `127.0.0.1`이 아닌** 경우: devhub가 DuckDNS를 자동으로 설정합니다(기본값 켜짐). 이를 껐거나 설정에 실패했거나 Cloudflare를 쓰는 경우에는 devhub가 DNS 레코드를 업데이트하지 않으므로(할 수 없으므로) duckdns.org에서 IP를 `127.0.0.1`로 직접 설정하거나 Cloudflare DNS → 레코드에서 A 레코드를 추가하세요(프록시 상태: DNS 전용). **공개 DNS는 이미 `127.0.0.1`을 알려 주는데 이 컴퓨터에서 해석하지 못하는** 경우: 테스트 결과가 "네거티브 캐시"라면(로컬 DNS가 A 레코드를 설정하기 전에 그 이름을 조회했고 아직 "레코드 없음"이라는 옛 응답을 캐시하고 있는 상태이며, 보통 최대 10분) 만료를 기다리거나 로컬 DNS 캐시를 비우세요(Windows `ipconfig /flushdns`, macOS `sudo dscacheutil -flushcache; sudo killall -HUP mDNSResponder`, Linux `sudo resolvectl flush-caches`). **hosts는 수정하지 마세요.** 계속 실패하고 캐시도 아닐 때만 공유기, 회사 DNS 또는 브라우저의 DNS 리바인딩 보호가 사설 IP로 해석되는 공개 도메인을 차단하고 있는 것이며, 그때에만 hosts 파일에 `127.0.0.1 <내 도메인>`(예: `127.0.0.1 <name>.duckdns.org`) 줄을 추가하세요: macOS／Linux는 `/etc/hosts`(sudo 필요), Windows는 `C:\Windows\System32\drivers\etc\hosts`(관리자 권한으로 편집) |
| 회사 네트워크에서 인증서 발급이 밖으로 나가지 못함 | `HTTPS_PROXY`(필요하면 `NO_PROXY`도)를 붙여 시작하고 Node가 22.21 이상(또는 24.5 이상)인지 확인하세요. [회사 프록시](https-proxy.md#회사-프록시)를 참고하세요. 시작할 때 "HTTPS_PROXY not supported"가 출력되면 Node가 너무 오래된 것입니다 |
| DuckDNS: "TXT 전파 시간 초과" | DoH와 UDP 조회가 모두 실패했습니다(이 컴퓨터에서 `cloudflare-dns.com`／`dns.google`에 닿지 않고 UDP 53도 막혀 있음). `HTTPS_PROXY`를 설정하거나, DuckDNS가 지연된 것이라면 다시 시도하면 됩니다. 리졸버는 `tls.txtResolvers`로 바꿀 수 있습니다. 예: `{ "doh": ["https://dns.example.com/dns-query"], "udp": [] }`(`udp`를 빈 배열로 두면 UDP 비활성화). DuckDNS: "rejected"는 token이 잘못되었거나 token과 서브도메인이 같은 계정의 것이 아니라는 뜻입니다 |
| 브라우저에 도메인에서 "이 경로에 서비스가 없음"이 표시됨 | 프록시는 동작하지만 이 경로를 처리하는 것이 없습니다. 페이지에 지금 설정된 서비스와 상태가 나열되며 각각 클릭할 수 있습니다. 서비스를 추가한 뒤 새로고침하세요: 해당 페이지의 "서비스 추가" 또는 [https-proxy.md](https-proxy.md#고급-라우팅)를 참고하세요. `/`를 어떤 서비스에 지정하면 그 서비스가 홈페이지에 응답합니다. `/`를 가진 서비스가 없는 동안에는 홈페이지가 기본적으로 `/devhub/`의 관리 UI로 리디렉션됩니다(`server.adminViaProxy`가 꺼져 있으면 이 페이지를 보여 주고 켜는 방법을 설명합니다) |
| 브라우저에 "api: 백엔드가 응답하지 않음"이 표시됨 | 서비스가 시작되지 않았거나 아직 시작 중입니다. 페이지에는 devhub가 파악한 상태가 표시됩니다. 페이지의 버튼을 누르고 관리 UI에서 시작을 확인하면 원래 페이지로 돌아옵니다. 페이지는 계속 확인하다가 연결되면 서비스를 엽니다. 시작에 실패하면 이유와 "Log 보기"가 표시됩니다. 페이지는 브라우저의 선호 언어를 따릅니다 |

## worktree와 서비스

| 증상 | 해결 방법 |
|---|---|
| 시작하거나 인수할 때 port를 시스템 프로세스가 점유하고 있음 | devhub는 시스템 프로세스를 인수하지 않습니다. 대표적인 경우는 macOS의 `ControlCenter`(AirPlay 수신기)가 5000을 점유하는 것입니다: 시스템 설정 → 일반 → AirDrop 및 Handoff → "AirPlay 수신기"를 끄거나 다른 port를 사용하세요 |
| 서비스가 시작되지 않고 도구 버전 또는 envFile이 없다고 표시됨 | `devhub env <service> --here`(또는 편집기의 "환경 스냅샷")를 실행하세요. 실제 cwd, 환경 변수의 출처, 도구 버전 확인이 나열됩니다. `requires`가 맞지 않으면 안내에 따라 nvm／fnm／mise／asdf로 버전을 바꾼 뒤 `devhub server restart`를 실행하세요(devhub는 시작될 때의 `PATH`를 상속합니다). `.nvmrc` 같은 파일에서 자동 감지한 버전의 불일치는 로그에 경고만 남기고 시작을 막지 않습니다 |
| 헤더의 "worktree 소스" 알약이 주황색임(worktree 소스 없음) | devhub가 아직 아는 repo가 없습니다: Orca가 없고 설정에 `repos`도 없으며, 에이전트가 repo 안에서 호출한 적도 없습니다. 알약을 열면 이유와 해결 방법이 나옵니다: 헤더의 "더보기" 메뉴에서 "repo 목록"으로 repo를 추가하거나(또는 `devhub repo add`, 설정에 `repos` 추가. [getting-started.md](getting-started.md#repo-목록과-worktree-소스) 참고) Orca를 설치하세요. 해결한 뒤 헤더의 "더보기" 메뉴에서 "worktree 새로고침"을 누릅니다 |
| 헤더에 "worktree 목록이 오래되었을 수 있음: …"이 표시됨 | 이번에 `orca`가 실패했고(devhub는 이미 한 번 다시 시도했습니다) 마지막으로 성공한 목록을 사용하고 있습니다. 서비스는 계속 시작할 수 있습니다. 메시지의 이유를 읽어 보세요. 세션 변수와 관련된 오류라면 devhub가 0.3.1 이상인지 확인하세요(`devhub server restart`). 이전 버전은 오래된 agent 세션 환경 변수를 상속합니다 |
| 헤더의 "worktree 소스" 알약에 초록색 "worktree: git"이 표시됨 | 오류가 아닙니다. Orca를 쓸 수 없어서 worktree를 git으로 가져오고 있습니다(설정의 `repos`와 자동 발견한 repo). Orca를 쓰려면 설치하고 실행하세요 |
| GitLab 프로젝트 이름 대신 경로 이름이 표시됨 | 정상입니다. `glab`으로 조회할 수 없으면(설치되지 않음, 로그인하지 않음, 연결 불가) devhub는 origin의 경로 이름으로 대체합니다(5초 타임아웃). 고친 뒤 "worktree 새로고침"을 누르면 갱신됩니다. 결과는 `.devhub/gitlab-names.json`에 캐시됩니다 |

## CLI와 agent

| 증상 | 해결 방법 |
|---|---|
| CLI가 exit 4(devhub에 연결할 수 없음)를 반환함 | devhub가 실행 중이 아니거나 `DEVHUB_URL` 주소가 잘못되었습니다. 오류 메시지의 명령으로 시작하세요. [agents.md](agents.md#종료-코드)를 참고하세요 |
| CLI가 exit 5(서비스를 다른 세션이 claim함)를 반환함 | 빼앗지 마세요. `--wait-claim 5m`을 붙여 claim이 만료되거나 보유자가 해제할 때까지 기다리거나 사용자에게 보고하세요. [agents.md](agents.md#claim)를 참고하세요 |

## Windows

| 증상 | 해결 방법 |
|---|---|
| Windows: 443／80을 IIS／HTTP.sys가 점유함 | [windows.md](windows.md#iis가-443과-80을-점유할-때)를 참고하세요 |
| 그 밖의 Windows 문제 | [windows.md](windows.md)를 참고하세요. 단계별 인수 확인과 보고 형식은 [windows-acceptance.md](windows-acceptance.md)를 참고하세요 |
