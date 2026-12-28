---
title: "제한 사항"
---

[← README로 돌아가기](../../README.ko.md)｜[문서 목차](README.md)｜[繁體中文](../limitations.md)｜[English](../en/limitations.md)

# 제한 사항

<dl class="limits">
<dt>플랫폼</dt>
<dd>macOS, Linux, Windows에서 동작합니다. Windows에는 SIGTERM이 없어서 창이 없는 콘솔 서비스는 정상 종료할 수 없고, devhub는 항상 <code>taskkill /T /F</code>로 프로세스 트리를 종료합니다. 실제 Windows에서의 완전한 검증도 아직 필요합니다. Windows에서는 IIS/HTTP.sys가 443/80을 점유할 수 있으며, devhub는 이유를 설명하지만 IIS를 자동으로 멈추지는 않습니다.</dd>
<dt>worktree</dt>
<dd>worktree는 항상 <code>git worktree list</code>로 가져오며, Orca는 이름만 보완하므로 Orca 없이도 모두 쓸 수 있습니다. devhub는 알고 있는 repo만 인식합니다: 설정의 <code>repos</code>, 에이전트가 devhub를 호출한 적이 있는 repo(자동 발견, devhub 상태에만 기록), 서비스가 사용한 worktree, Orca의 프로젝트. 그 밖의 repo는 관리 화면의 “repo 목록”이나 <code>devhub repo add</code>로 추가하세요. git 소스에는 Orca의 “보관”이 없으며 <code>git worktree prune</code> 후에야 사라집니다.</dd>
<dt>의존성과 상태 점검</dt>
<dd>의존 조건은 <code>service_started</code>와 <code>service_healthy</code>뿐이며 <code>service_completed_successfully</code>는 아직 지원하지 않습니다. 상태 점검은 누군가 상태를 조회할 때(UI를 열어 둠, 또는 CLI/API 호출)에만 수행되며, unhealthy는 표시용일 뿐 자동 재시작(<code>restart</code> 정책)은 없습니다.</dd>
<dt>도구 버전</dt>
<dd>재현 가능한 환경은 <code>envFile</code>과 도구 버전 <em>확인</em>만 다룹니다. 설치, 버전 전환, 툴체인 고정은 하지 않습니다(그런 용도로는 devenv, mise, asdf를 쓰세요). 버전은 devhub 시작 시점의 <code>PATH</code>에서 가져오므로 전환한 뒤에는 devhub를 재시작하세요. <code>envFile</code>은 변수 확장을 하지 않고 프로세스 서비스만 지원합니다. 자동 감지한 버전 파일은 경고만 하며, <code>global.json</code>의 rollForward는 "같은 메이저이고 그보다 낮지 않음"으로 근사합니다.</dd>
<dt>MCP</dt>
<dd>MCP 서버는 그룹화된 17개 도구입니다(서비스, 스택, 설정, 프록시, TLS 등을 포함). token 쓰기, <code>logs --follow</code>, <code>service show --reveal</code>(MCP는 항상 비밀을 마스킹)은 의도적으로 뺐고, 동의가 필요한 작업에는 <code>confirm</code>이 필요합니다. Claude Code, Codex, Antigravity plugin 모두 자동으로 등록하며, 약 0.147.0 이전 Codex만 설정을 직접 추가해야 합니다.</dd>
<dt>AI 제안</dt>
<dd>Codex는 <code>--ignore-user-config</code>로 실행해 <code>config.toml</code>을 읽지 않습니다(모델, provider 등은 Codex 기본값). Antigravity는 임시 설정 디렉터리로 실행해 사용자의 <code>settings.json</code>, <code>mcp_config.json</code>, plugin을 읽지 않습니다(모델은 Antigravity 기본값). 이는 Antigravity 도움말에 없는 <code>--gemini_dir</code> 매개변수에 기대므로 감지할 때 실제로 시험하며, 이후 버전에서 지원하지 않으면 "MCP를 격리할 수 없음"으로 표시하고 사용을 거부합니다. 로그의 비밀 마스킹은 흔한 형식만 잡습니다.</dd>
<dt>브라우저 알림</dt>
<dd>브라우저 알림은 관리 화면 탭이 열려 있는 동안에만 동작합니다(service worker도 서버 푸시도 없음). 백그라운드 탭은 브라우저가 타이머를 제한하므로(Chrome은 약 5분 뒤 분당 한 번으로 줄어듭니다) 알림이 최대 1분 늦을 수 있으며, https 또는 localhost가 필요합니다.</dd>
<dt>관리 API</dt>
<dd>관리 API는 기본적으로 token이 없습니다. 보호 수단은 127.0.0.1에만 바인딩, Host/Origin/<code>Sec-Fetch-Site</code> 검사, 사용자 지정 헤더, CSP이며, 브라우저에서 다른 웹사이트를 막아 줍니다. 같은 컴퓨터의 다른 프로세스나 사용자, 프록시 도메인과 오리진을 공유하는 다른 개발 사이트는 여전히 호출할 수 있습니다. 이를 막으려면 <code>server.requireToken</code>(고정 token 하나이며 계정, 역할, 만료 없음)을 켜고 <code>server.adminViaProxy</code>를 끄세요. 둘 다 기본값은 꺼짐이라 공용 호스트에서는 기본값을 권장하지 않습니다. token의 쿠키는 port와 관계없이 호스트 이름 범위로 지정됩니다.</dd>
<dt>비밀 마스킹</dt>
<dd>서비스 설정의 env 값은 API와 CLI에서 기본적으로 마스킹됩니다(필드 이름과 URL 안의 인증 정보로 판단하므로, 이름이 비밀처럼 보이지 않는 값은 마스킹되지 않습니다). 하지만 <code>--reveal</code>에는 추가 인증이 없어서 API를 호출할 수 있는 사람은 누구나 원본을 얻을 수 있습니다.</dd>
<dt>업데이트</dt>
<dd>새 버전 알림은 원격 <code>main</code>의 버전 번호와 코어 버전만 비교하며 자동으로 업데이트하거나 재시작하지 않습니다. 코어가 바뀌는 업데이트는 여전히 devhub 서버 재시작이 필요하고, 그동안 프록시와 관리 화면은 몇 초 동안 연결되지 않습니다(관리 중인 서비스에는 영향이 없습니다). 재시작 시 관리 프로세스를 이어받는 동작은 실제 Windows에서 아직 검증되지 않았습니다. 오프라인일 때의 단발성 실패는 표시되지 않고, 3번 연속 실패했을 때만 헤더에 표시됩니다.</dd>
<dt>컨테이너 빌드</dt>
<dd>컨테이너 빌드는 <code>context</code>, <code>file</code>, <code>args</code>, <code>target</code>만 지원하며 secret, ssh, 멀티 플랫폼은 지원하지 않습니다. 변경은 내용 해시로 감지합니다. 컨텍스트가 너무 크면(2만 개 파일 또는 1GB 초과) 먼저 <code>.dockerignore</code>를 추가하세요. 엔진(podman 또는 Docker)은 설정에서만 고르며 자동 대체는 없고, devhub가 빌드한 이미지는 자동으로 정리되지 않습니다.</dd>
<dt>프록시</dt>
<dd>프록시는 일부러 작게 만들었습니다. 브라우저 쪽은 HTTP/2, 백엔드로는 항상 HTTP/1.1이며 HTTP/3은 없습니다. 라우트별 업스트림 여러 개(부하 분산), 압축, 캐시도 없고, HTTP/2 위의 WebSocket은 전달하지 않습니다(HTTP/1.1을 씁니다).</dd>
<dt>서브도메인</dt>
<dd>서브도메인 라우트에는 <code>*.호스트이름</code>을 포함하는 인증서가 필요합니다. 로컬 CA는 포함하지만, Let's Encrypt 모드에서 devhub는 단일 호스트 이름의 인증서만 신청하고 와일드카드는 다루지 않습니다. 서브도메인을 쓰려면 로컬 CA로 바꾸거나 직접 준비한 와일드카드 인증서를 쓰세요.</dd>
<dt>로컬 CA</dt>
<dd>로컬 CA는 단일 <code>proxy.host</code>와 그 서브도메인에 대해서만 발급합니다. 루트 CA의 신뢰는 직접 설치해야 하고(devhub는 명령만 보여 주며 권한을 올리지 않습니다), 폐기나 교체는 없습니다. Let's Encrypt 모드는 Cloudflare와 DuckDNS만 지원합니다.</dd>
<dt>워크스페이스 잠금은 접근 제어가 아닙니다</dt>
<dd><code>git worktree lock</code> 그대로입니다. <code>rm -rf</code>와 <code>git worktree remove -f -f</code>는 막지 못하며 누구나 <code>git worktree unlock</code>을 실행할 수 있습니다. 고정 경로 검사는 문자열 비교이며 서비스 설정과 거기서 직접 호출하는 스크립트만 봅니다.</dd>
</dl>
