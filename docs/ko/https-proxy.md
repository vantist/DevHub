---
title: "HTTPS 리버스 프록시"
---

[← README로 돌아가기](../../README.ko.md)｜[문서 목차](README.md)｜[繁體中文](../https-proxy.md)｜[English](../en/https-proxy.md)

# HTTPS 리버스 프록시

목차: [개요](#개요)・[Cloudflare](#cloudflare)・[DuckDNS](#duckdns)・[로컬 CA(Let's Encrypt 없이)](#로컬-calets-encrypt-없이)・[직접 준비한 인증서](#직접-준비한-인증서)・[고급 라우팅](#고급-라우팅)・[설정 패널](#설정-패널)・[회사 프록시](#회사-프록시)・[기존 리버스 프록시에서 마이그레이션](#기존-리버스-프록시에서-마이그레이션)・[문제 해결](#문제-해결)・[제한 사항](#제한-사항)

## 개요

프로세스 하나가 443／80에서 대기하며 경로 접두사(또는 서브도메인)에 따라 각 서비스로 요청을 전달합니다. 브라우저 쪽은 HTTP/2를 지원하고 Let's Encrypt 인증서(DNS-01)는 자동으로 발급·갱신되므로 Caddy나 nginx를 설치할 필요가 없습니다. 서비스의 경로, port, `stripPrefix`는 [configuration.md](configuration.md)를, 443／80 바인딩에서 운영 체제별 차이는 [getting-started.md](getting-started.md#443과-80-바인딩)를 참고하세요.

인증서 모드는 세 가지이며 `tls.mode`로 고릅니다(설정하지 않으면 `letsencrypt`이므로 예전 설정은 바꿀 필요가 없습니다).

| `tls.mode` | 인증서 출처 | 필요한 것 |
|---|---|---|
| `letsencrypt`(기본) | Let's Encrypt, DNS-01 검증, 자동 발급·갱신 | 도메인과 DNS 공급자 token: **Cloudflare**(도메인이 Cloudflare에서 호스팅됨) 또는 **DuckDNS**(무료 `<name>.duckdns.org`) |
| `local-ca` | devhub가 자체 루트 CA를 생성해 서버 인증서를 발급하고 만료 전에 자동으로 다시 서명 | 도메인도 token도 필요 없음. 루트 CA를 내 컴퓨터에서 한 번 신뢰하게 함(대체 수단. 아래 권장 순서 참고) |
| `custom` | 직접 준비한 인증서와 개인 키 파일 | PEM 파일 두 개. devhub는 갱신하지 않으므로 파일을 교체하세요 |

### 권장 순서

| 순서 | 상황 | 모드 |
|---|---|---|
| 1 | 도메인이 없음 | [DuckDNS](#duckdns)(무료. `tls.mode`는 `letsencrypt` 그대로) |
| 2 | 내 도메인이 있음 | [Cloudflare](#cloudflare)(`tls.mode`는 `letsencrypt` 그대로) |
| 3 | 오프라인이거나 회사 네트워크가 외부 접속을 막음 | [로컬 CA](#로컬-calets-encrypt-없이)(대체 수단) |

DuckDNS와 Cloudflare 인증서는 공개적으로 신뢰되므로 브라우저, Firefox, Node.js에 추가 신뢰 설정이 필요 없고 macOS와 Windows에서도 sudo가 필요 없습니다. `local-ca`는 컴퓨터마다 루트 CA 신뢰를 한 번 설치해야 하므로(sudo가 필요한 플랫폼도 있고 Firefox는 따로 가져와야 합니다) 마지막에 둡니다.

| | DuckDNS | Cloudflare | `local-ca` |
|---|---|---|---|
| sudo 필요 | 아니요 | 아니요 | 플랫폼에 따라 다름: macOS 시스템 키체인과 Linux는 필요, Windows(현재 사용자)는 불필요 |
| 외부 네트워크 필요 | 발급과 갱신 때 | 발급과 갱신 때 | 아니요 |
| token 필요 | 예(DuckDNS) | 예(Cloudflare API token) | 아니요 |
| 내 도메인 필요 | 아니요 | 예 | 아니요 |
| `/etc/hosts`가 필요할 수 있음 | 가능: `127.0.0.1`로 해석되는 공개 도메인은 DNS 리바인딩 보호에 차단될 수 있습니다. [troubleshooting.md](troubleshooting.md) 참고 | 같음 | 아니요: `dev.localhost`는 브라우저가 항상 로컬 컴퓨터로 해석합니다 |
| 인증서가 공개 CT 로그에 남음 | 예(호스트 이름을 공개적으로 검색할 수 있게 됨) | 예 | 아니요 |
| 루트 CA 신뢰 설치 필요 | 아니요 | 아니요 | 예(Firefox는 따로 가져오기) |

**443／80의 sudo는 인증서 모드와 무관합니다**: 이 표는 인증서에 대한 것일 뿐입니다. Linux에서는 어느 모드든 일반 사용자가 1024 미만 port에 바인딩할 수 없습니다. `setcap`을 한 번 실행하거나(그 node에만 권한 부여) `DEVHUB_HTTPS_PORT`로 높은 port를 설정하세요(그러면 URL에 port가 필요합니다. 예: `https://dev.example.com:8443/<경로>`). macOS와 Windows는 sudo가 필요 없습니다. [getting-started.md](getting-started.md#443과-80-바인딩)를 참고하세요.

`proxy.host`가 없으면 프록시는 꺼지고 나머지 기능은 평소처럼 동작합니다. 관리 UI는 `http://127.0.0.1:4999`에서 계속 사용할 수 있습니다.

부팅할 때 프록시는 관리 API보다 먼저 시작되므로 프록시의 실패가 `127.0.0.1:4999`에 영향을 주지 않습니다.

## Cloudflare

기존 환경이 없는 새 멤버를 위한 방법입니다.

1. **도메인 준비**: DNS가 Cloudflare에서 호스팅되는 `dev.example.com` 같은 도메인 또는 서브도메인을 준비합니다.
2. **DNS를 이 컴퓨터로 향하게 하기**: A 레코드 `dev.example.com` → `127.0.0.1`을 추가합니다(Cloudflare 프록시, 회색 구름은 끕니다). 이렇게 하면 브라우저가 내 컴퓨터에 연결됩니다.
3. **Cloudflare API token 만들기**: Cloudflare 대시보드에서 My Profile → API Tokens → Create Token → Create Custom Token으로 가서 다음 권한을 줍니다.
   - Zone → Zone → Read
   - Zone → DNS → Edit

   Zone Resources는 그 도메인이 있는 zone으로 제한합니다. 만든 뒤 token을 복사합니다(한 번만 표시됩니다).

   > token은 본인의 비밀입니다. 관리 UI의 "설정"에 입력하거나(아래 설정 패널 절 참고) 다음 단계에서 터미널로 env 파일을 직접 만드세요. agent에게 붙여 넣지 마세요. agent가 요구하지도 않습니다.
4. **cf.env 만들기**:

   ```sh
   mkdir -p ~/.config/devhub
   printf 'CLOUDFLARE_API_TOKEN=<내 token>\n' > ~/.config/devhub/cf.env
   chmod 600 ~/.config/devhub/cf.env
   ```

   형식은 한 줄 `CLOUDFLARE_API_TOKEN=<token>`입니다. 파일 권한은 600으로 유지하고 어떤 repo에도 절대 넣지 마세요. 대신 환경 변수 `CLOUDFLARE_API_TOKEN`을 설정할 수도 있습니다.
5. **proxy.host 설정**: `services.json`에 `"proxy": { "host": "dev.example.com", … }`를 넣고 devhub를 재시작합니다. 처음 시작할 때 자동으로 인증서를 요청하며 수십 초가 걸립니다(헤더의 Proxy 행에 진행 상황이 표시됩니다).
6. 이후에는 각 서비스에 `https://dev.example.com/<경로>`로 접속합니다.
7. 브라우저에서 열리지 않으면(127.0.0.1로 해석되는 도메인이 DNS 리바인딩 보호에 차단됨) hosts 파일(macOS／Linux는 `/etc/hosts`, Windows는 `C:\Windows\System32\drivers\etc\hosts`)에 `127.0.0.1 dev.example.com` 줄을 추가하세요. [troubleshooting.md](troubleshooting.md)를 참고하세요. devhub는 Cloudflare A 레코드를 갱신하지 않습니다. Cloudflare DNS → Records에서 `dev.example.com`이 `127.0.0.1`을 가리키는 A 레코드를 직접 추가하세요(프록시 상태: DNS 전용).

**인증서와 갱신**: 인증서와 ACME 계정 키는 `certDir`(기본 `~/.config/devhub/certs/`, 디렉터리 700, 키 600)에 저장됩니다. 시작할 때 기존 인증서는 30일을 넘게 남아 있으면 재사용됩니다. devhub가 실행되는 동안 12시간마다 확인하고 만료가 가까워지면 자동으로 갱신하며 재시작 없이 핫 리로드합니다. 헤더의 Proxy 행에 만료일이 표시되고 수동 갱신도 할 수 있습니다(2단계 확인). Let's Encrypt는 같은 도메인에 요청 제한이 있으므로(중복 인증서는 주당 5개) 수동 갱신은 아껴서 쓰세요. token은 발급할 때만 읽으며 로그에 남기거나, 표시하거나, 다른 파일에 쓰지 않습니다.

## DuckDNS

내 도메인이 없다면 무료 [DuckDNS](https://www.duckdns.org) 서브도메인(`<name>.duckdns.org`처럼 이름은 자유롭게 정할 수 있음)을 쓸 수 있습니다.

**인터넷에서 들어오는 접근은 필요 없습니다**: DuckDNS의 A 레코드는 `127.0.0.1`을 가리키므로 브라우저는 내 컴퓨터에만 연결합니다. 이 컴퓨터가 `duckdns.org`와 Let's Encrypt에 **밖으로 연결**할 수 있으면 됩니다. 인증서를 받은 뒤에는 90일 동안 오프라인으로 작업할 수 있지만 갱신(만료 30일 전부터 12시간마다 확인)에는 외부 접속이 필요합니다.

1. **가입하고 서브도메인 만들기**: <https://www.duckdns.org>에 접속해 GitHub, Google 등의 계정으로 로그인하고 도메인 입력란에 원하는 이름(`<name>` 등)을 넣은 뒤 add domain을 누릅니다.
2. **IP를 127.0.0.1로 설정하기**: 하지 않아도 됩니다. 기본적으로(`tls.duckdnsSetIp`. 없으면 `true`로 취급) devhub가 연결 테스트와 인증서 요청 때 A 레코드가 `127.0.0.1`이 아니면 자동으로 설정하고 반영될 때까지 기다립니다. 이 서브도메인을 다른 용도로도 쓰는 경우에만 고급 섹션에서 끄세요. 꺼져 있으면 devhub는 **내 DNS 레코드를 갱신하지 않으므로** 그 도메인 행의 current ip에 `127.0.0.1`을 입력하고 update ip를 직접 누르세요.
3. **token을 받아 env 파일 만들기**: token은 DuckDNS 홈페이지 위쪽에 있습니다.

   ```sh
   mkdir -p ~/.config/devhub
   printf 'DUCKDNS_TOKEN=<내 token>\n' > ~/.config/devhub/duckdns.env
   chmod 600 ~/.config/devhub/duckdns.env
   ```

   파일은 어떤 repo에도 넣지 마세요. 환경 변수 `DUCKDNS_TOKEN`을 설정할 수도 있습니다(파일보다 우선합니다).
4. **`tls.dnsProvider` 설정**: `services.json`에:

   ```json
   "proxy": { "host": "<name>.duckdns.org", "rules": [] },
   "tls": { "dnsProvider": "duckdns" }
   ```

   `proxy.host`는 한 단계짜리 `<name>.duckdns.org`여야 하며 그렇지 않으면 Proxy 알약의 팝오버에 이유가 표시됩니다. `tls.duckdnsEnvFile`로 env 파일 위치를 바꿀 수 있고 `tls.duckdnsSetIp`(기본 켜짐. A 레코드를 자동 설정)는 위에서 설명한 대로입니다.
5. **처음 시작**: `node devhub.mjs`. devhub는 DuckDNS의 TXT 레코드를 설정하고 공개 DNS(1.1.1.1, 8.8.8.8)에서 보이게 된 뒤에야 Let's Encrypt에 검증을 알립니다. 보통 수십 초가 걸리고 최대 약 3분을 기다리며 시간이 초과되면 Proxy 행에 오류가 표시됩니다. 끝나면 `https://<name>.duckdns.org/<경로>`로 서비스에 접속합니다. 열리지 않으면 [troubleshooting.md](troubleshooting.md)의 hosts 파일 항목을 참고하세요.

**제한과 보안**: DuckDNS는 도메인당 TXT 레코드를 하나만 허용하므로 같은 도메인의 인증서를 devhub 인스턴스 두 개가 동시에 요청하게 하지 마세요. token은 발급과 갱신 때만 읽으며 로그, UI, 오류 메시지, 요청 URL(프록시 로그에 기록되는 것)에서는 항상 `token=***`로 마스킹됩니다.

## 로컬 CA(Let's Encrypt 없이)

오프라인이거나 회사 네트워크가 외부 접속을 막을 때의 대체 수단입니다. `tls.mode`를 `local-ca`로 설정하면 devhub가 처음 시작할 때 자체 루트 CA를 생성하고 그것으로 `proxy.host`의 서버 인증서를 발급합니다. **도메인도 DNS token도 외부 연결도 필요 없습니다**. 방식은 [mkcert](https://github.com/FiloSottile/mkcert), Caddy의 내부 발급자와 같습니다.

```json
"proxy": { "host": "dev.localhost" },
"tls": { "mode": "local-ca" }
```

1. **호스트 이름 고르기**: `dev.localhost`(또는 아무 `*.localhost`)가 가장 수고가 적습니다. RFC 6761에 따라 브라우저가 항상 로컬 컴퓨터로 해석하므로 hosts를 수정할 필요가 없습니다. 내 도메인(`devhub.test`나 `dev.corp.example` 등)도 쓸 수 있지만 DNS나 `/etc/hosts`가 `127.0.0.1`을 가리키도록 해 두어야 합니다.
2. **devhub 시작**: `~/.config/devhub/ca/`(Windows는 `%APPDATA%\devhub\ca\`)에 `rootCA.pem`(루트 인증서, 10년)과 `rootCA-key.pem`(개인 키, 권한 600, 디렉터리 700)이 만들어지고 서버 인증서는 `certs/local-ca/`에 놓입니다.
3. **신뢰 설치**(한 번만):

   ```sh
   devhub ca path     # rootCA.pem의 경로를 출력합니다
   devhub ca trust    # 각 플랫폼의 설치 명령을 출력합니다
   ```

   명령은 출력만 되며 **직접 실행합니다**. devhub는 권한을 상승시키거나 시스템 신뢰를 마음대로 바꾸지 않습니다. macOS는 `security add-trusted-cert`를 씁니다(System 키체인에는 sudo가 필요하고 login 키체인에는 필요 없습니다). Linux는 `update-ca-certificates`／`update-ca-trust`(sudo 필요) 또는 `certutil`로 Chrome／Firefox의 NSS 데이터베이스에 씁니다. Windows는 `certutil -addstore`를 씁니다(현재 사용자에게는 관리자 권한이 필요 없습니다). Node.js 프로그램은 시스템 신뢰를 읽지 않으므로 `NODE_EXTRA_CA_CERTS=<rootCA.pem의 경로>`도 설정하세요. 설정 패널에서 "로컬 CA"를 고르면 같은 경로, 지문, 명령도 표시됩니다.
4. `https://dev.localhost/<경로>`를 엽니다.

![설정 패널: 로컬 CA](../images/en/tls-local-ca.png)

- **인증서 세부 정보**: ECDSA P-256. 서버 인증서의 유효 기간은 365일이며 `proxy.host`, `*.<host>`, `localhost`, `*.localhost`, `127.0.0.1`, `::1`, 그리고 `proxy.domains`의 각 도메인과 그 `*.<도메인>`을 포함합니다. 만료 30일 전에 다시 서명하고 핫 리로드합니다(Let's Encrypt와 같은 12시간 단위 확인). 루트 CA나 호스트 이름이 바뀌면 이전 서버 인증서를 감지해 다시 서명합니다.
- **루트 CA 개인 키가 신뢰의 기점입니다**: `rootCA-key.pem`을 얻은 사람은 내 컴퓨터가 신뢰하는 어떤 웹사이트의 인증서든 발급할 수 있습니다. 개인 키는 CA 디렉터리에만 있으며 로그, 관리 API, CLI 출력, repo에 절대 나타나지 않습니다. 다른 컴퓨터로 복사하거나 동기화되는 폴더에 두거나 클라우드에 백업하지 마세요. devhub는 Name Constraints를 설정하지 않으므로 신뢰는 내 개발용 컴퓨터에만 설치하고 동료에게 배포하지 마세요.
- **CA 파일이 불완전하거나 만료됨**: 파일이 하나만 남았거나, 인증서와 개인 키가 짝이 맞지 않거나, 루트 CA가 만료되었다면 devhub는 프록시 시작을 거부하고 이유를 설명합니다. 자동으로 다시 만들지 않습니다(이미 설치한 신뢰가 무효화되기 때문입니다). 다시 만들려면 먼저 `ca/`의 두 파일을 삭제한 다음 신뢰를 다시 설치하세요.
- **Let's Encrypt로 되돌리기**: 패널 또는 `devhub tls apply --yes --set mode=letsencrypt --reissue`가 기존 설정으로 다시 요청합니다(요청 제한 있음, 2단계 확인 필요). `local-ca`로 전환할 때는 외부에 요청하지 않으므로 확인이 필요 없습니다.
- 루트 CA는 시스템 신뢰에서 자동으로 제거되지 않습니다. 더 이상 필요하지 않으면 `devhub ca trust`가 나열하는 제거 명령으로 지우세요.

## 직접 준비한 인증서

회사 내부 CA가 서명한 인증서나 mkcert／openssl로 생성한 파일이 이미 있다면:

```json
"proxy": { "host": "dev.corp.example" },
"tls": { "mode": "custom", "certFile": "~/certs/dev.crt", "keyFile": "~/certs/dev.key" }
```

- 두 파일은 PEM이어야 하고 개인 키는 암호화되지 않아야 합니다. 시작할 때와 12시간마다 다시 읽습니다. 개인 키가 인증서와 일치해야 하고, 만료되지 않아야 하며, `proxy.host`(SAN)를 포함해야 합니다. 하나라도 어긋나면 Proxy 행에 이유가 표시됩니다. [추가 도메인](#추가-도메인) 중 포함하지 않는 것이 있으면 그 도메인만 미포함으로 표시됩니다. **devhub는 갱신하지 않습니다**: 파일을 교체하면 12시간 안에 자동으로 핫 리로드되며 바로 다시 읽으려면 수동 갱신을 누르세요.
- 경로는 홈 디렉터리 아래만 허용합니다. 설정 패널의 "연결 테스트"가 같은 검사를 수행합니다.
- 인증서의 신뢰는 그것을 발급한 CA가 결정합니다. 자체 서명 CA라면 컴퓨터에 신뢰를 직접 설치해야 합니다(`devhub ca trust`가 다루는 것은 devhub가 직접 생성하는 루트 CA뿐입니다).

## 고급 라우팅

이것들은 모두 선택 사항이며 서비스에 설정합니다. 이 설정이 없는 서비스는 이전과 똑같이 동작합니다. 필드 목록은 [configuration.md](configuration.md#필드-레퍼런스)를, UI에서는 서비스 편집기의 "고급 라우팅" 섹션입니다(기본적으로 접혀 있으며 무언가 설정되어 있으면 자동으로 열립니다).

```json
"shopApi": { "path": "/shop-api", "port": 5001, "stripPrefix": true },
"docs":    { "host": "docs", "path": "/", "port": 5002 },
"legacy":  { "path": "/old", "port": 5003, "rewritePrefix": "/v2", "timeout": 30,
             "requestHeaders": { "X-Env": "dev", "Cookie": null }, "responseHeaders": { "X-Frame-Options": null } }
```

![서비스 편집 시의 고급 라우팅 필드](../images/en/route-options.png)

- **서브도메인(`host`)**: `"host": "docs"`는 `docs.<proxy.host>`로 확장되며 전체 이름을 쓸 수도 있습니다. 경로 접두사와 함께 쓸 수 있습니다. `path: "/"`는 그 호스트 이름 아래의 모든 경로를 뜻하며 `/docs` 같은 접두사만 쓸 수도 있습니다. `host`가 있는 서비스는 그 호스트 이름에서만 적용되며 우선합니다. `host`가 없는 서비스는 모든 호스트 이름에 적용됩니다(이전과 같음, [추가 도메인](#추가-도메인) 제외). 같은 `path`를 서로 다른 `host` 아래에서 다시 쓸 수 있습니다. 관련 없는 도메인에 자체 인증서를 주고 다른 서비스와 분리하려면 [추가 도메인](#추가-도메인), port로 나누려면 [추가 listener](#추가-listener), 백엔드가 `[::1]`에만 바인딩한다면 [업스트림 주소](#업스트림-주소)를 보세요.
  - **인증서가 서브도메인을 포함해야 합니다**: `local-ca`는 이미 `*.<proxy.host>`를 포함하므로 아무것도 필요 없습니다. `custom`에는 와일드카드(`*.<host>`) 또는 각 서브도메인을 포함하는 직접 준비한 인증서가 필요합니다. **`letsencrypt` 모드에서 devhub는 단일 이름 `proxy.host`만 요청하고 와일드카드는 요청하지 않으므로 서브도메인에서 인증서 오류가 납니다**. 대신 `local-ca`를 쓰세요. 와일드카드 인증서 요청은 일부러 넣지 않았습니다. DuckDNS는 도메인당 TXT 레코드를 하나만 허용하므로 `host`와 `*.host`를 함께 검증하면 실패하고 Cloudflare 이외의 동작은 보장할 수 없기 때문입니다.
  - 서브도메인은 `127.0.0.1`로 해석되어야 합니다: `*.localhost`는 브라우저에서 항상 로컬로 해석됩니다. 사용자 지정 도메인에는 DNS 와일드카드 또는 `/etc/hosts` 줄이 각각 하나씩 필요합니다.
- **경로**: `stripPrefix: true`는 전달하기 전에 `path`를 제거합니다. `rewritePrefix: "/v2"`는 `path`를 `/v2`로 바꿉니다(`/shop/x` → `/v2/x`). 둘 중 하나만 고르세요. 둘 중 하나를 설정하면 브라우저에서 끝 슬래시 없이 `/shop`을 열 때(GET／HEAD이고 `Accept`에 `text/html` 포함) `/shop/`으로 302 리다이렉트합니다(쿼리 유지, 캐시 안 함). 그래야 페이지의 상대 리소스가 도메인 루트가 아니라 접두사 아래에서 해석되어 404가 나지 않습니다. API, curl, POST는 전처럼 전달합니다. `proxy.rules`에 해당 규칙이 있으면 규칙이 우선합니다.
- **헤더**: `requestHeaders`와 `responseHeaders`는 `{이름: 값}`이며 값이 `null`이면 그 헤더를 제거합니다(이름은 대소문자를 구분하지 않음). `responseHeaders`의 값은 `[{from, to}]`일 수도 있으며 이는 기존 헤더 값 안의 부분 문자열을 바꿉니다(헤더가 없으면 건너뜀. 예: `"Content-Security-Policy": [{ "from": "frame-src 'self'", "to": "frame-src 'self' https://x" }]`). 예전 `rewriteHeaders` 필드도 읽을 수 있으며 자동으로 `responseHeaders`에 병합됩니다(같은 헤더에서는 `responseHeaders`가 우선). 요청 헤더는 X-Forwarded-* 뒤에 적용되므로 그것들도 덮어쓸 수 있습니다.
- **Host와 X-Forwarded-\***: 기본적으로 브라우저의 `Host`가 유지되고 `X-Forwarded-For／Proto／Host`는 덮어씁니다(클라이언트가 보낸 값은 신뢰하지 않음). `changeOrigin: true`는 업스트림의 `Host`를 `127.0.0.1:<port>`로 바꿉니다(원래 Host는 `X-Forwarded-Host`에 남음). `xForwarded: false`는 `X-Forwarded-*`를 전혀 보내지 않습니다.
- **타임아웃**: `timeout: 30`(초) = 업스트림이 30초 연속으로 데이터를 보내지 않으면 504로 응답하고 중단합니다. 유휴 타임아웃이므로 데이터가 계속 오는 스트림에는 영향이 없지만 하트비트가 없는 SSE는 그보다 길면 끊어집니다. WebSocket에는 적용되지 않습니다. 설정하지 않으면 타임아웃이 없습니다.
- **WebSocket과 SSE**: WebSocket 업그레이드는 그대로 전달되고(HMR이 동작하며 경로 다시 쓰기와 헤더 설정도 적용됩니다) SSE 같은 스트리밍 응답은 버퍼링 없이 조각조각 도착합니다.
- **HTTP/2**: 같은 443에서 ALPN으로 협상합니다. 브라우저는 `h2`를 쓰고 WebSocket은 HTTP/1.1을 쓰며 백엔드는 항상 HTTP/1.1입니다. `curl --http2`로 확인할 수 있습니다.
- **일치하는 서비스 없음(404)**: 브라우저(`Accept`에 `text/html` 포함)에는 설명 페이지가 표시되며 지금 설정된 서비스 경로가 상태와 함께 나열되고(클릭 가능) 관리 UI를 여는 버튼과 서비스 추가 방법이 나옵니다. 나열하는 것은 경로, 서비스 이름, 상태뿐이며 port나 설정은 절대 표시하지 않고 `host`를 선언한 서비스는 그 호스트 이름에서만 나열됩니다. `server.adminViaProxy`가 꺼져 있으면(`/devhub/`가 404를 반환) 대신 로컬 주소 `http://127.0.0.1:4999`가 표시됩니다. 다른 클라이언트(API, curl)에는 이전처럼 일반 텍스트 `<host> dev proxy: no route`와 404가 돌아갑니다. **루트 경로 `/`**: `/`를 어떤 서비스에 지정하면 그 서비스가 항상 `/`에 응답하며 이 페이지는 나타나지 않습니다. `/`를 가진 서비스가 없을 때 브라우저에서 도메인의 홈페이지(`https://<proxy.host>/`)를 열면 `/devhub/`의 관리 UI로 리디렉션됩니다(302. `server.adminViaProxy`는 기본적으로 켜짐). 꺼져 있으면 페이지가 관리 UI는 `/devhub/`에 있다는 것, 먼저 설정에서 "프록시 호스트(/devhub/)로 관리 UI 열기 허용"을 체크하거나(또는 `devhub server proxy-admin on` 실행) 해야 한다는 것, 그동안에는 `http://127.0.0.1:4999`를 쓸 수 있다는 것을 설명합니다. 리디렉션은 302이며 캐시되지 않으므로 나중에 `/`를 서비스에 지정하면 바로 적용됩니다. curl 같은 브라우저가 아닌 요청과 `/` 이외의 경로는 리디렉션되지 않습니다.

![일치하는 서비스가 없을 때의 설명 페이지](../images/en/no-route.png)

- **백엔드가 실행 중이 아님**: 브라우저에는 설명 페이지가 표시되며 서비스 이름, devhub가 파악한 상태(시작 안 됨／시작 중／빌드 중／중지 중), "devhub를 열어 서비스 시작" 버튼이 나옵니다. 다른 클라이언트(API, curl)에는 이전처럼 일반 텍스트 502가 돌아가며 시간 초과는 504입니다.
- **시작하고 바로 돌아오기**: 버튼을 누르면 관리 화면이 열리고 바로 "이 worktree로 <서비스>을(를) 시작할까요?"라고 묻습니다(지금 선택된 worktree가 미리 선택되어 있고 바꿀 수 있습니다). 확인하면 바로 시작하고 원래 URL(경로와 쿼리 문자열 포함)로 돌아갑니다. 확인을 취소하고 서비스 행에서 직접 시작해도 같아서, 서비스가 시작되면 원래 페이지로 자동으로 돌아갑니다("돌아가지 않기"로 취소). `server.adminViaProxy`가 꺼져 있으면 버튼은 이 컴퓨터의 `http://127.0.0.1:4999`를 엽니다.
- **자동 확인**: GET 요청이 연결할 수 없는 백엔드에 닿으면 설명 페이지가 직접 서비스 상태를 확인해 진행 상황을 보여 주고, 연결되면 바로 서비스를 엽니다. 시작에 실패하면 이유와 "Log 보기" 링크를 보여 주고 멈춥니다(자세한 이유는 이 컴퓨터의 브라우저에만 돌려줍니다). 확인 요청은 `X-Devhub-Probe: 1`을 달고 프록시가 직접 답하며 백엔드로 전달하지 않습니다. 간격은 1초에서 10초까지 점점 늘고, 백그라운드 탭에서는 30초마다, 15분 뒤 멈춥니다. 시간 초과(504)와 GET이 아닌 요청의 오류 페이지는 확인하지 않습니다.
- **보안**: 확인과 시작은 관리 화면에서 하며, 설명 페이지는 관리 API를 호출하지 않습니다. 관리 API의 Host／Origin／Sec-Fetch-Site 검사, `server.adminViaProxy`, token은 바뀌지 않습니다. 설명 페이지의 CSP는 해시로 고정한 내장 확인 스크립트만 허용하며 같은 출처로만 연결합니다. 돌아갈 URL은 https의 프록시 도메인, 그 하위 도메인, 서비스가 선언한 `host`, [추가 도메인](#추가-도메인), [추가 listener](#추가-listener)의 port만 허용합니다.
- **페이지 언어와 스타일**: 페이지는 브라우저의 `Accept-Language`에 따라 번체 중국어, 영어, 일본어, 한국어로 표시됩니다(모든 중국어는 번체 중국어로, 그 외는 영어로 매핑). 관리 UI와 모양을 맞췄으며 자체 완결적입니다(외부 리소스는 없고, 백엔드가 응답하지 않는 페이지에만 내장 확인 스크립트가 있음).

![백엔드가 실행 중이 아닐 때의 설명 페이지](../images/en/proxy-error.png)

![설명 페이지에서 관리 화면으로 왔을 때의 시작 확인](../images/en/proxy-launch.png)

`proxy.rules`의 `proxy` 규칙도 `rewritePrefix`, `requestHeaders`, `responseHeaders`, `changeOrigin`, `xForwarded`, `timeout`을 받습니다.

**트레이드오프**: Caddy, Traefik, portless, nginx의 로컬 개발 사용법을 본떠 devhub가 포함한 것은 설정이 한두 줄이면 되고 로컬 개발에 분명한 가치가 있는 부분 집합뿐입니다(서브도메인, 다시 쓰기, 헤더, 타임아웃, HTTP/2, 오류 페이지). **하지 않은 것**: 경로당 여러 업스트림／로드 밸런싱(worktree를 번갈아 쓰려면 각 서비스에 별도의 경로나 서브도메인을 주세요), HTTP/3, 압축, 캐시, 백엔드 TLS, 정규식 다시 쓰기, 재시도.

### 추가 도메인

`proxy.domains`에는 `proxy.host` 외의 도메인을 나열합니다. 도메인마다 자체 인증서를 가지며 SNI로 선택됩니다. 운영 환경의 "FQDN마다 분리" 구성을 로컬에서 재현하기 위한 것으로, 예를 들어 결과물 공유 셸과 결과물 내용을 서로 다른 도메인에 둘 때 리버스 프록시를 하나 더 띄울 필요가 없습니다.

```json
"proxy": { "host": "dev.example.com", "domains": ["share.example.dev"] },
"services": { "artifactShell": { "host": "share.example.dev", "path": "/", "port": 5100 } }
```

- **명시한 서비스만**: 추가 도메인에서는 `host`가 그 도메인인 서비스만 일치하며, `host`가 없는 서비스는 여기에 나타나지 않습니다(기본 도메인에서는 이전처럼 대상입니다). 관리 화면 `/devhub/`, `/`에서 관리 화면으로의 리디렉션, `proxy.rules`는 기본 도메인에서만 동작합니다. 추가 도메인에서 일치하는 서비스가 없으면 404 설명 페이지를 돌려주며 그 도메인의 서비스만 나열합니다.
- **검증**: `proxy.host` 자체나 그 하위 도메인(`api.<proxy.host>` 등, 이런 것은 서비스의 `host`에 쓰세요), 중복, IP 주소는 받지 않습니다. DuckDNS 모드에서는 모든 도메인이 `<name>.duckdns.org`여야 합니다. 오류 메시지는 어느 항목인지 알려 줍니다.
- **인증서**:

  | `tls.mode` | 동작 |
  |---|---|
  | `letsencrypt` | 도메인마다 한 장을 신청해 `certDir/<도메인>/`에 저장합니다(기본 도메인의 위치는 그대로입니다). 추가할 때는 새로 넣은 도메인만 차례로 신청하며 두 번 확인해야 합니다(CLI에서는 `--reissue`도 붙입니다). 갱신은 하나씩 확인합니다. 한 도메인의 실패(DNS token에 그 zone 권한이 없는 경우 등)는 기본 도메인과 다른 도메인에 영향을 주지 않으며, 설정은 그대로 기록되고 Proxy 상태에 이유가 표시됩니다. 나중에 따로 다시 시도할 수 있습니다(수동 갱신) |
  | `local-ca` | 서버 인증서를 다시 서명해 SAN에 각 도메인과 `*.<도메인>`을 넣고 핫 리로드합니다. 확인은 필요 없습니다 |
  | `custom` | 준비한 인증서를 그대로 씁니다. 포함하지 않는 도메인은 Proxy 상태에 미포함으로 표시되며 다른 도메인은 평소대로 동작합니다 |

- **제거**: 목록에서 빼면 그 도메인의 인증서와 경로를 더 이상 제공하지 않습니다. `certDir`의 인증서 파일은 남으며 다시 추가하면 재사용됩니다.
- **DNS**: 모든 도메인이 `127.0.0.1`로 해석되어야 합니다. DuckDNS에서 "A 레코드를 127.0.0.1로 자동 설정"이 켜져 있으면 인증서를 신청할 때 함께 설정됩니다. Cloudflare에서는 A 레코드(DNS only)를 직접 추가하거나 hosts 파일에 적으세요.
- **설정 방법**: 설정 패널의 호스트 이름 아래에 있는 "다른 도메인"(값이 있으면 자동으로 펼쳐지며 한 건씩 추가·제거), CLI에서는 `devhub tls apply --yes --set 'domains=["share.example.dev"]'`(`[]`이면 비움), MCP에서는 `devhub_tls apply`. 세 가지 모두 같은 검증을 씁니다.
- **하위 호환**: 서비스의 `host`에 `proxy.domains`에 없는 전체 도메인을 쓴 경우도 이전처럼 동작합니다(기본 인증서를 쓰며 분리되지 않음). 서비스 편집기에는 다른 도메인에 추가해야 자체 인증서와 분리가 적용된다는 안내가 나옵니다. `proxy.domains`가 없거나 `[]`이면 아무것도 바뀌지 않습니다.

### 추가 listener

서비스에 `listen`을 설정하면 devhub가 `127.0.0.1:<listen>`에 HTTPS listener를 하나 더 열고, 그 서비스는 그 port에서만 동작합니다(기본 listener인 443에서는 동작하지 않습니다). "같은 도메인에서 port별로 나누는" 구성, 예를 들어 `https://dev.example.com:8444`를 재현할 때 씁니다.

```json
"services": {
  "artifactShell":   { "path": "/", "port": 5100, "listen": 8444 },
  "artifactContent": { "path": "/", "port": 5200, "listen": 8445 }
}
```

- 같은 `listen`의 서비스는 listener 하나를 함께 쓰며 `path`로 나뉩니다. `listen`을 설정한 서비스는 단독 `/`를 `path`로 쓸 수 있습니다. 경로 충돌은 `listen`, `host`, `path`가 모두 같을 때만 성립합니다.
- 모든 플랫폼에서 항상 `127.0.0.1`에 바인딩하며 `[::1]`의 같은 port는 백엔드에 남겨 둡니다.
- 값은 1024–65535여야 하며 devhub 자신의 port(관리 port 4999, `DEVHUB_HTTPS_PORT`, `DEVHUB_HTTP_PORT`)는 쓸 수 없습니다.
- **앱이 Host의 port로 모드를 판단하는 경우**(브라우저는 `:8444`를 열고 앱 자신도 8444에서 대기): `listen`과 `port`에 같은 번호를 쓰고, 백엔드를 `[::1]`에 바인딩한 뒤 `upstreamHost: "::1"`을 설정합니다. devhub가 `127.0.0.1:8444`를 쓰고 있어 `::1`이 없으면 자기 자신에게 전달하게 되므로 저장할 때 거부됩니다. 백엔드가 받는 `Host`는 `dev.example.com:8444`입니다.

  ```json
  "services": { "artifactShell": { "path": "/", "port": 8444, "listen": 8444, "upstreamHost": "::1" } }
  ```

- 설정 변경은 재시작 없이 바로 반영됩니다. 새 port는 열리고, 그 port를 쓰는 마지막 서비스를 삭제하면 닫힙니다.
- 어떤 port를 다른 프로그램이 쓰고 있으면 그 port만 "port 사용 중"으로 표시되며 기본 listener와 다른 listener는 평소대로 동작합니다. 해제한 뒤 `devhub proxy rebind`(또는 Proxy 팝오버의 다시 바인딩)로 모든 listener를 다시 바인딩합니다.
- 추가 listener에는 80번 리디렉션이 없습니다. 관리 화면, `/` 리디렉션, `proxy.rules`도 여기서는 동작하지 않습니다.
- 화면에서는 서비스 편집기 "고급 라우팅"에서 `host`와 같은 줄에 있는 "listen port", CLI에서는 `devhub service update <서비스> --set listen=8444`입니다.

### 업스트림 주소

`upstreamHost`는 프록시가 전달할 로컬 주소를 정합니다. `127.0.0.1`(기본), `::1`, `localhost` 중 하나이며 그 밖의 값은 거부됩니다. 프록시가 외부로 가는 발판이 되지 않게 하기 위해서입니다. HTTP, WebSocket, "백엔드가 실행되지 않음" 감지 모두 이 주소를 씁니다. 백엔드가 `[::1]`에만 바인딩하면(ASP.NET Core의 `applicationUrl`이 `http://[::1]:5100`인 경우 등) 기본값인 `127.0.0.1`로 전달할 때 "백엔드가 실행되지 않음"이 보이므로 `"::1"`을 설정하세요. `devhub service suggest`는 그런 `launchSettings.json`을 읽으면 자동으로 채웁니다.

```json
"services": { "api": { "path": "/api", "port": 5100, "upstreamHost": "::1" } }
```

화면에서는 서비스 편집기 "고급 라우팅"의 "업스트림 주소" 드롭다운, CLI에서는 `devhub service update api --set upstreamHost=::1`입니다. `proxy.rules`는 여전히 `127.0.0.1`로 전달합니다.

### 프록시 상태

헤더의 Proxy 팝오버는 두 부분으로 나뉩니다. "인증서"는 도메인마다 한 줄(만료일 또는 오류), "리스너"는 port마다 상태 점 하나(`443/80` 기본 listener와 각 `listen`, 사용 중이거나 실패하면 이유 포함)를 표시합니다. `devhub proxy status`와 MCP `devhub_proxy status`도 같은 `certs`와 `listeners`를 돌려줍니다.

![Proxy 팝오버의 인증서와 리스너 상태](../images/en/proxy-status.png)

## 설정 패널

헤더 오른쪽의 "설정" 아이콘 버튼은 패널을 열며 `services.json`을 직접 편집하지 않고 인증서 모드(Let's Encrypt／로컬 CA／직접 준비한 인증서), `proxy.host`, 다른 도메인(`proxy.domains`, [추가 도메인](#추가-도메인) 참고), `tls.dnsProvider`, 각 공급자의 env 파일 경로, token, `tls.txtResolvers`, `tls.duckdnsSetIp`, 인증서 디렉터리를 조정할 수 있습니다. TXT 리졸버, "A 레코드를 127.0.0.1로 자동 설정"(기본 켜짐), 인증서 디렉터리는 펼칠 수 있는 섹션의 고급 옵션입니다.

![설정 패널](../images/en/tls-panel.png)

HTTPS 프록시가 설정되어 사용 가능해지면(대기 중, 인증서 유효) `http://127.0.0.1:4999`에서 연 관리 UI가 버튼과 함께 "이제 `https://<proxy.host>/devhub/`에서 관리 UI를 열 수 있습니다"라고 제안합니다. `server.adminViaProxy`가 꺼져 있으면 제안은 먼저 트레이드오프를 설명하며(허용하면 이 컴퓨터에서 도메인을 아는 누구나 그 주소에서 devhub를 관리할 수 있게 됩니다. 로컬 연결만 받으며 언제든 끌 수 있습니다) "허용하고 열기"를 눌러야만 설정이 기록됩니다. "괜찮습니다"는 제안을 닫으며 브라우저별로 기억됩니다(`localStorage`. 도메인이 바뀌면 다시 묻습니다). 인증서가 실패했거나 프록시가 비정상이거나 이미 프록시 도메인에서 UI를 열었다면 표시되지 않습니다.

![프록시가 준비되었을 때의 제안](../images/en/proxy-note.png)

패널 위쪽에는 독립된 스위치가 두 개 있으며 체크하면 설정이 직접 기록되고 "적용" 흐름에는 포함되지 않습니다: "agent 세션 시작 시 devhub 자동 시작"(기본 꺼짐, `server.autoStart`. [agents.md](agents.md#서버-시작과-자동-시작) 참고)과 "프록시 도메인(/devhub/)으로 관리 UI 열기 허용"(기본 켜짐, `server.adminViaProxy`. 체크를 해제하면 프록시 도메인의 `/devhub/`는 404를 반환하고 관리 UI는 `http://127.0.0.1:4999`에서만 사용합니다. [development.md](development.md#프록시-진입점-끄기serveradminviaproxy) 참고). 관리 API에서 token이 켜져 있으면 패널에 token 파일의 위치도 표시됩니다.

- **token은 쓰기 전용입니다**: 입력을 비워 두면 = 변경 없음. 화면에는 "설정됨／설정되지 않음"과 파일 경로만 표시되며 API 응답, 오류 메시지, 로그에 token이 들어가는 일은 없습니다. "token 지우기"는 적용할 때 env 파일에서 그 줄을 제거합니다. 쓰기는 원자적(임시 파일 → 이름 변경)이며 파일은 600, 디렉터리는 700이고 파일 안의 다른 변수와 주석은 그대로 유지됩니다. 같은 이름의 환경 변수(`CLOUDFLARE_API_TOKEN`／`DUCKDNS_TOKEN`)는 여전히 파일보다 우선하며 패널이 이를 표시합니다.
- **경로 필드**: env 파일이나 인증서 디렉터리를 비워 두면 = 기본 경로(필드 아래에 표시됨. macOS／Linux는 `~/.config/devhub/…`, Windows는 `%APPDATA%\devhub\…`). env 파일, 직접 준비한 인증서 파일, 개인 키 파일, 인증서 디렉터리 필드 옆의 "선택…"(디렉터리는 폴더를, 나머지는 파일을 고릅니다. 레이블에 절대 경로라고 적혀 있습니다)은 **devhub가 실행 중인 컴퓨터**에서 네이티브 대화상자를 엽니다(macOS는 `osascript`, Windows는 PowerShell, Linux는 `zenity` 또는 `kdialog`. 브라우저는 전체 경로를 볼 수 없으므로 서버가 엽니다). 경로만 반환하고 파일은 절대 읽지 않습니다. 경로는 여전히 홈 디렉터리 아래여야 합니다. 데스크톱이 없거나 그 프로그램들이 없으면 패널이 그렇다고 알리고 경로를 직접 입력하도록 안내합니다. token 레이블 아래, 직접 준비한 인증서와 개인 키 파일 아래, 인증서 디렉터리 아래의 경로는 Finder／탐색기에서 그 파일을 보여 주는 링크입니다(Linux에서는 포함된 폴더를 엽니다. 파일이 아직 없으면 가장 가까운 기존 디렉터리를 엽니다). 열 수 있는 것은 현재 설정에 있는 env 파일, 직접 준비한 인증서 파일, 개인 키 파일, 인증서 디렉터리뿐이며 임의의 경로는 안 됩니다. 둘 다 UI 전용입니다(`POST /api/tls/pick-file`, `POST /api/tls/reveal`). CLI는 `devhub tls show`에서 경로를 얻고 `--set cfEnvFile=…`로 설정합니다.
- **인증서가 실제로 있는 곳**: 패널은 필드 아래에 사용 중인 절대 경로를 표시합니다. 새로 만든 Windows 설정은 더 이상 `~/.config/devhub/certs`를 고정으로 쓰지 않으며 기본적으로 token 파일 옆의 `%APPDATA%\devhub`에 있습니다. **기존 설정은 바뀌지 않습니다**: 설정에 이미 `~/.config/devhub/certs`가 적힌 Windows 사용자는 인증서가 `C:\Users\<나>\.config\devhub\certs`에 그대로 있으며 패널이 그대로 표시합니다. 통일하려면 경로를 직접 바꾸세요(기존 인증서는 옮겨집니다).
- **DuckDNS 전용 항목**: "A 레코드를 127.0.0.1로 자동 설정"(기본 켜짐)과 "TXT 리졸버"(DoH, UDP)는 고급 섹션 "DuckDNS 고급: A 레코드와 TXT 리졸버"에 있으며 DNS 공급자가 duckdns일 때만 나타납니다. Cloudflare는 이것들을 쓰지 않습니다.
- **적용한 뒤**: token 쓰기 또는 지우기가 성공하면 입력란이 비워지고(되돌려 표시하지 않음) 레이블이 "설정됨"으로 바뀌며 패널이 token을 저장했다고 알립니다. 어느 단계든 실패하면(경로에 쓸 수 없음, 권한, 쓴 뒤 읽을 수 없음) 패널이 파일 경로와 함께 오류를 표시하고 입력한 token을 유지해 다시 시도할 수 있게 하며 조용히 실패하지 않습니다.
- **연결 테스트**(인증서는 요청하지 않음): Cloudflare는 zone이 존재하고 DNS 레코드를 읽을 수 있는지 확인합니다(zone이 권한 정보를 반환하면 DNS 편집 권한도 확인하고, 아니면 쓰지 않고는 확인할 수 없다고 적습니다). DuckDNS에는 읽기 전용 API가 없으므로 `clear=true`로 그 서브도메인의 TXT 레코드(보통 비어 있음)를 지우는 방식으로 token과 서브도메인을 검증합니다. 그다음 A 레코드가 `127.0.0.1`이 아니고 `tls.duckdnsSetIp`가 꺼져 있지 않으면(기본 켜짐) `127.0.0.1`로 설정하고 공개 DNS가 반영하기를 기다립니다(최대 약 30초). 호스트 이름이 `127.0.0.1`로 해석되는지도 확인합니다. 해석에 실패하면 공개 DoH로 A 레코드를 조회해 원인을 구분합니다: 공개 DNS에 A 레코드가 없거나 `127.0.0.1`이 아님(DuckDNS는 자동으로 설정됩니다. 꺼져 있거나 설정에 실패했거나 공급자가 Cloudflare이면 devhub가 내 DNS 레코드를 갱신하지 않는다(할 수 없다)는 것과 직접 해야 할 일이 결과에 나옵니다. 꺼져 있을 때는 일회성 "A 레코드 지금 설정" 버튼이 있고 CLI에서는 `devhub tls test --set-ip --yes`입니다). 공개 DNS는 이미 `127.0.0.1`을 알려 주는데 이 컴퓨터에서 해석하지 못하면 로컬 DNS에 직접 묻습니다: 레코드 없음과 SOA가 돌아오면 네거티브 캐시입니다(A 레코드를 설정하기 전에 그 이름을 조회함. 결과에 남은 시간(분)과 캐시 비우기 명령이 표시되며 hosts는 권하지 않습니다). 계속 실패하고 캐시도 아닐 때(DNS 리바인딩 보호)에만 hosts 파일 수정을 권합니다(Windows `C:\Windows\System32\drivers\etc\hosts`는 관리자 권한 필요, macOS／Linux `/etc/hosts`는 sudo 필요). 결과는 패널 안에 표시됩니다.
- **인증서 모드**: "로컬 CA"를 고르면 패널에 루트 CA 경로, SHA-256 지문, 각 플랫폼의 신뢰 명령이 표시됩니다(현재 플랫폼의 것이 맨 위에 펼쳐짐). "직접 준비한 인증서"를 고르면 인증서와 개인 키 파일 필드가 표시됩니다. DNS 공급자와 token이 있는 것은 "Let's Encrypt"뿐입니다. 모드를 바꾼 뒤 적용하면 인증서가 다시 발급／로드되어 핫 리로드됩니다. Let's Encrypt로 전환할 때만 2단계 확인이 필요합니다.
- **적용**: 먼저 token을 쓰고 이어서 `services.json`을 원자적으로 씁니다. **Let's Encrypt 모드에서는 호스트 이름이나 DNS 공급자가 바뀔 때만 인증서를 다시 요청하며** 페이지에서 2단계 확인을 받습니다(서버에서도 강제됩니다). Let's Encrypt가 요청 횟수를 제한하기 때문입니다. 호스트 이름이 바뀌어도 그 호스트에 이미 유효한 인증서가 있으면 재사용하고, 공급자만 바뀌었다면 새 공급자를 검증하기 위해 새 요청을 강제합니다. 성공하면 인증서는 재시작 없이 핫 리로드됩니다. 호스트 이름을 바꾼 뒤에는 새 URL을 여세요(패널에 표시되며 `127.0.0.1`로 해석되어야 합니다). 다른 필드의 변경은 인증서를 요청하지 않으며 인증서 디렉터리를 바꾸면 기존 인증서와 ACME 계정 키가 새 디렉터리로 옮겨집니다.
- **실패 시 롤백**: 인증서 발급이나 파일 쓰기의 어느 단계든 실패하면 env 파일이 복원되고 설정은 기록되지 않습니다. 이전 인증서와 설정은 계속 동작하며 패널이 이유를 표시합니다.
- **보안**: 새 API(`/api/tls*`)는 같은 Host／Origin／`X-Devhub` 검사를 사용합니다. 경로 필드는 홈 디렉터리 아래의 경로만 허용하며 `..`, 상대 경로, 홈 디렉터리 자체는 거부합니다. env 파일을 홈 디렉터리 바로 아래에 둘 수 없습니다(그 디렉터리가 700으로 설정되므로). 환경 변수로 잠긴 필드(`DEVHUB_CF_ENV`, `DEVHUB_DUCKDNS_ENV`, `DEVHUB_CERT_ROOT`, `DEVHUB_DNS_PROVIDER`)는 패널에서 바꿀 수 없습니다.

**token은 본인의 비밀이며 여기에서 입력합니다**: agent는 요구하지도 다루지도 않으며 대화에 붙여 넣으라고 하지도 않습니다. 없거나 잘못되었을 때 agent나 CLI가 보는 메시지는 이 패널을 가리킵니다(`https://<프록시 호스트>/devhub/` 또는 `http://127.0.0.1:4999` → 오른쪽 위의 "설정"). `devhub tls apply`에는 `--token-stdin`／`--token-file`도 있으며 이는 본인이 자기 터미널에서 실행하는 대안이고 agent가 대신 실행하지 않습니다.

## 회사 프록시

외부 연결(Let's Encrypt, Cloudflare, DuckDNS)은 환경 변수에 따라 회사 프록시를 거칩니다.

```sh
HTTPS_PROXY=http://proxy.corp.example:8080 NO_PROXY=.corp.example node devhub.mjs
```

- `HTTPS_PROXY`, `HTTP_PROXY`, `NO_PROXY`를 지원합니다(대문자든 소문자든). `localhost`와 `127.0.0.1`은 항상 직접 연결되며 영향을 받지 않습니다.
- Node에 내장된 `http.setGlobalProxyFromEnv`를 사용하며 추가 패키지는 없습니다. **최소 Node 22.21(또는 24.5)이 필요합니다**. 그보다 오래된 버전에서는 devhub가 시작할 때 경고를 출력하고 직접 연결합니다.
- 관리 UI와 리버스 프록시가 로컬 서비스로 전달하는 트래픽은 영향을 받지 않습니다.
- DuckDNS의 TXT 전파 확인은 DNS-over-HTTPS(fetch를 쓰므로 프록시를 거침)와 공개 리졸버에 대한 UDP 53을 모두 사용하며 둘 중 하나라도 찾으면 통과하므로 회사 네트워크가 UDP 53을 막아도 동작합니다.

## 기존 리버스 프록시에서 마이그레이션

`reverse_proxy` 경로를 하나씩 서비스로 다시 씁니다.

1. 경로 일치 `/foo`와 `/foo/*` → `path: "/foo"`.
2. 전달 대상 `127.0.0.1:5001` → `port: 5001`.
3. 전달하기 전에 접두사를 제거한다면(Caddy의 `uri strip_prefix`, nginx `proxy_pass`의 끝 슬래시) → `stripPrefix: true`, 아니면 `false`.
4. 고정된 내용만 반환하거나 리디렉션만 하는 경로 → `proxy.rules`의 `respond`／`redirect`. 전달만 하고 서비스에 속하지 않는 경로(HMR 등) → `proxy` 규칙. [configuration.md](configuration.md#proxyrules)를 참고하세요.
5. 응답 헤더의 교체, 추가, 제거(Caddy의 `header_down`) → `responseHeaders`. 요청 헤더(`header_up`) → `requestHeaders`. 호스트 이름에 따른 분할(`@api host api.example.com`) → `host`. [고급 라우팅](#고급-라우팅)을 참고하세요.

마이그레이션 전이든 후든 이전 리버스 프록시 프로세스가 정말 종료되었는지 확인하세요. 그렇지 않으면 443／80이 계속 점유됩니다([troubleshooting.md](troubleshooting.md) 참고).

## 문제 해결

인증서, 443／80 바인딩, DNS 리바인딩(`/etc/hosts`), 회사 네트워크, DuckDNS 전파 시간 초과 같은 증상은 [troubleshooting.md](troubleshooting.md)에 모아 두었습니다.

## 제한 사항

- Let's Encrypt 모드에서 지원하는 DNS 공급자: Cloudflare와 DuckDNS(DNS-01). 다른 공급자는 `src/server/dnsproviders.mjs`에 직접 추가해야 합니다(`setTxt`와 `removeTxt`를 구현하면 충분). 둘 다 아닌 도메인에는 `local-ca` 또는 `custom`을 쓰세요.
- 로컬 CA는 `proxy.host`, `proxy.domains`와 각각의 와일드카드 서브도메인을 포함하는 서버 인증서 한 장을 서명합니다. 신뢰는 직접 설치하며 devhub가 권한을 상승시키는 일은 없습니다. 폐기(CRL／OCSP)나 루트 CA 교체는 없으므로 루트 CA를 바꾸려면 파일을 삭제하고 다시 만들어야 합니다.
- 직접 준비한 인증서는 갱신되지 않으며 암호화된 개인 키는 지원하지 않습니다. 인증서 파일은 한 쌍뿐이므로 모든 추가 도메인을 포함해야 합니다.
- 추가 listener에는 80번 리디렉션이 없습니다. 추가 도메인마다 다른 DNS 공급자나 token을 쓸 수 없습니다. `proxy.rules`는 기본 listener와 `proxy.host`에서만 동작합니다.
- HTTP/2(ALPN)는 브라우저 쪽에서 지원하고 백엔드는 항상 HTTP/1.1입니다. HTTP/3, 압축, 캐시는 없습니다. HTTP/2 위의 WebSocket(확장 CONNECT)은 지원하지 않으며 브라우저는 HTTP/1.1로 대체합니다.
- 여러 업스트림이나 로드 밸런싱은 없습니다. Let's Encrypt 모드는 와일드카드 인증서를 요청하지 않으므로 서브도메인 경로에는 `local-ca` 또는 직접 준비한 와일드카드 인증서가 필요합니다.
