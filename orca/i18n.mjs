// 側欄 panel 的文字與「丟給 agent」的指令；panel 用 Orca 的介面語言挑一份。

const zh = {
  working: '處理中', upToDate: '已是最新（{l}）', hasNew: '有新版 {v}（目前 {l}）', dismiss: '關閉', runFailed: '無法執行：{err}', runUnknown: '找不到這個服務或動作', runBusy: '同時進行的動作太多，稍後再試', cloneNote: 'git clone（{l}）不比對遠端，用 git pull 更新',
  activity: '活動', system: '系統', proxyOff: 'Proxy 未啟用', domains: '網域與憑證', listeners: '監聽', routes: '路由', noRoutes: '還沒有路由', daysLeft: '剩 {n} 天', listening: '監聽中', notListening: '未監聽', proxyProblem: 'Proxy 異常',
  notices: '通知', noNotices: '這次開啟 Orca 以來沒有通知', audit: '稽核紀錄', noAudit: '還沒有紀錄', ok: '成功', fail: '失敗',
  version: '版本', latest: '最新版', engine: '容器引擎', noEngine: '沒有容器服務', containers: '{n} 個容器', autoStart: '自動啟動', restore: '啟動時恢復服務', ai: 'AI 建議', on: '開', off: '關', repos: 'Repo', worktrees: '{n} 個 worktree', wtInit: 'Worktree 初始化',
  aAddRoute: '新增路由', aAddDomain: '新增網域', aRenew: '續期憑證', aTls: 'TLS 設定', aLocalCa: '本機 CA', aInvestigate: '請 agent 排查', aCheckUpdate: '檢查更新', aEngineStart: '啟動引擎', aWtInit: '設定', aRepoAdd: '加入目前的 repo', aTurnOn: '開啟', aTurnOff: '關閉',
  openFull: '完整介面', refresh: '重新整理', loading: '讀取中', attention: '要處理', services: '服務', stacks: '組合', projects: '專案',
  stoppedTitle: 'devhub 未執行', noServices: '還沒有服務', noStacks: '還沒有組合',
  running: '執行中', stopped: '停止', starting: '啟動中', stopping: '停止中', building: '建置中', occupied: 'port 被占用', partial: '部分執行', unhealthy: '不健康', failed: '啟動失敗',
  url: '網址', worktree: 'Worktree', deps: '依賴', claim: '保留', schedule: '下次定時重啟', health: '健康檢查', env: '環境變數', log: 'Log', showLog: '看 Log',
  newVersion: '有新版 {v}', needRestart: '新版已安裝，要重啟 devhub',
  aDebug: '請 agent 查錯', aStart: '啟動', aStop: '停止', aRestart: '重啟', aRebuild: '重建', aSwitch: '切到此 worktree', aClaim: '保留', aRelease: '解除保留', aEdit: '改設定',
  aStackStart: '整組啟動', aStackStop: '整組停止', aStackEdit: '修改', aStackNew: '新增組合', aUpdate: '請 agent 更新', aStartServer: '請 agent 啟動',
  filled: '已填進「{title}」的輸入框，按 Enter 送出', launched: '開了新的 agent 並填好指令，按 Enter 送出', agentWaiting: 'agent 正在等你回覆，處理完再按一次', agentNotReady: '新的 agent 還沒就緒，等它出現輸入框後再按一次', noWorkspace: '先在 Orca 打開一個 workspace', askFailed: '填不進去：{err}',
  p: {
    addRoute: '用 devhub 新增一條 proxy 路由：', addDomain: '用 devhub 新增一個 proxy 網域：', renew: '用 devhub 續期 proxy 憑證', tls: '用 devhub 調整 TLS 憑證設定：', localCa: '用 devhub 改用本機 CA，需要我操作的步驟列給我',
    investigate: '用 devhub 排查這個狀況：{n}', checkUpdate: '用 devhub plugin check 看 devhub 有沒有新版', engineStart: '用 devhub 啟動容器引擎', wtInit: '用 devhub 查看 repo「{n}」的 worktree 初始化設定，建議要怎麼改', repoAdd: '用 devhub 把目前這個 repo 加進 repo 清單',
    autoStartOn: '執行 devhub server autostart on', autoStartOff: '執行 devhub server autostart off', restoreOn: '執行 devhub server restore on', restoreOff: '執行 devhub server restore off', aiOn: '啟用 devhub 的 AI 建議（devhub ai enable），先把授權內容列給我確認', aiOff: '執行 devhub ai disable',
    debug: '用 devhub 查服務 {n} 為什麼失敗：看狀態與 Log，找出原因並提出修法',
    start: '用 devhub 啟動服務 {n}', stop: '用 devhub 停止服務 {n}', restart: '用 devhub 重啟服務 {n}', rebuild: '用 devhub 重建服務 {n} 的映像並重啟',
    switch: '用 devhub 把服務 {n} 切到目前這個 worktree 並重啟', claim: '用 devhub 保留服務 {n}，原因：', release: '用 devhub 解除服務 {n} 的保留', edit: '用 devhub 修改服務 {n} 的設定：',
    stackStart: '用 devhub 啟動組合「{n}」', stackStop: '用 devhub 停止組合「{n}」', stackEdit: '用 devhub 修改組合「{n}」：', stackNew: '用 devhub 新增一個組合，包含這些服務：',
    projectStart: '用 devhub 啟動專案「{n}」的所有服務', projectStop: '用 devhub 停止專案「{n}」的所有服務',
    update: '把 devhub plugin 更新到最新版（先用 devhub plugin list 列出要更新哪些給我確認）', restartServer: '用 devhub server restart 重啟 devhub 伺服器套用新版', startServer: '用 devhub server start 啟動 devhub 伺服器',
  },
};

const en = {
  working: 'Working', upToDate: 'Up to date ({l})', hasNew: 'Version {v} is available (now {l})', dismiss: 'Dismiss', runFailed: 'Could not run it: {err}', runUnknown: 'Unknown service or action', runBusy: 'Too many actions at once. Try again shortly', cloneNote: 'git clone ({l}) is not compared with the remote; update with git pull',
  activity: 'Activity', system: 'System', proxyOff: 'Proxy is off', domains: 'Domains and certificates', listeners: 'Listeners', routes: 'Routes', noRoutes: 'No routes yet', daysLeft: '{n} days left', listening: 'Listening', notListening: 'Not listening', proxyProblem: 'Proxy problem',
  notices: 'Notifications', noNotices: 'No notifications since Orca started', audit: 'Audit log', noAudit: 'Nothing recorded yet', ok: 'OK', fail: 'Failed',
  version: 'Version', latest: 'Latest', engine: 'Container engine', noEngine: 'No container services', containers: '{n} containers', autoStart: 'Autostart', restore: 'Restore services on start', ai: 'AI suggestions', on: 'On', off: 'Off', repos: 'Repos', worktrees: '{n} worktrees', wtInit: 'Worktree setup',
  aAddRoute: 'Add route', aAddDomain: 'Add domain', aRenew: 'Renew certificate', aTls: 'TLS settings', aLocalCa: 'Local CA', aInvestigate: 'Ask agent to look', aCheckUpdate: 'Check for updates', aEngineStart: 'Start engine', aWtInit: 'Configure', aRepoAdd: 'Add this repo', aTurnOn: 'Turn on', aTurnOff: 'Turn off',
  openFull: 'Full UI', refresh: 'Refresh', loading: 'Loading', attention: 'Needs attention', services: 'Services', stacks: 'Stacks', projects: 'Projects',
  stoppedTitle: 'devhub is not running', noServices: 'No services yet', noStacks: 'No stacks yet',
  running: 'Running', stopped: 'Stopped', starting: 'Starting', stopping: 'Stopping', building: 'Building', occupied: 'Port in use', partial: 'Partly running', unhealthy: 'Unhealthy', failed: 'Failed to start',
  url: 'URL', worktree: 'Worktree', deps: 'Depends on', claim: 'Claim', schedule: 'Next scheduled restart', health: 'Health check', env: 'Environment', log: 'Log', showLog: 'Show log',
  newVersion: 'Version {v} is available', needRestart: 'New version installed; devhub needs a restart',
  aDebug: 'Ask agent to debug', aStart: 'Start', aStop: 'Stop', aRestart: 'Restart', aRebuild: 'Rebuild', aSwitch: 'Switch to this worktree', aClaim: 'Claim', aRelease: 'Release', aEdit: 'Edit settings',
  aStackStart: 'Start all', aStackStop: 'Stop all', aStackEdit: 'Edit', aStackNew: 'New stack', aUpdate: 'Ask agent to update', aStartServer: 'Ask agent to start',
  filled: 'Typed into “{title}”. Press Enter to send', launched: 'Opened a new agent and typed the request. Press Enter to send', agentWaiting: 'The agent is waiting for your answer. Reply, then press again', agentNotReady: 'The new agent is not ready yet. Press again once its input box appears', noWorkspace: 'Open a workspace in Orca first', askFailed: 'Could not type it: {err}',
  p: {
    addRoute: 'Use devhub to add a proxy route: ', addDomain: 'Use devhub to add a proxy domain: ', renew: 'Use devhub to renew the proxy certificate', tls: 'Use devhub to change the TLS certificate settings: ', localCa: 'Use devhub to switch to the local CA, and list any step I have to do myself',
    investigate: 'Use devhub to look into this: {n}', checkUpdate: 'Run devhub plugin check to see whether there is a new devhub version', engineStart: 'Use devhub to start the container engine', wtInit: 'Use devhub to show the worktree setup of repo "{n}" and suggest changes', repoAdd: 'Use devhub to add this repo to its repo list',
    autoStartOn: 'Run devhub server autostart on', autoStartOff: 'Run devhub server autostart off', restoreOn: 'Run devhub server restore on', restoreOff: 'Run devhub server restore off', aiOn: 'Enable devhub AI suggestions (devhub ai enable); show me the consent terms first', aiOff: 'Run devhub ai disable',
    debug: 'Use devhub to find out why service {n} is failing: check its status and log, find the cause and propose a fix',
    start: 'Use devhub to start service {n}', stop: 'Use devhub to stop service {n}', restart: 'Use devhub to restart service {n}', rebuild: 'Use devhub to rebuild the image of service {n} and restart it',
    switch: 'Use devhub to switch service {n} to this worktree and restart it', claim: 'Use devhub to claim service {n}. Reason: ', release: 'Use devhub to release the claim on service {n}', edit: 'Use devhub to change the settings of service {n}: ',
    stackStart: 'Use devhub to start stack "{n}"', stackStop: 'Use devhub to stop stack "{n}"', stackEdit: 'Use devhub to edit stack "{n}": ', stackNew: 'Use devhub to create a stack with these services: ',
    projectStart: 'Use devhub to start every service of project "{n}"', projectStop: 'Use devhub to stop every service of project "{n}"',
    update: 'Update the devhub plugin to the latest version (first run devhub plugin list and show me what will be updated)', restartServer: 'Run devhub server restart to apply the new devhub version', startServer: 'Run devhub server start to start the devhub server',
  },
};

const ja = {
  working: '処理中', upToDate: '最新です（{l}）', hasNew: '新しいバージョン {v}（現在 {l}）', dismiss: '閉じる', runFailed: '実行できませんでした：{err}', runUnknown: 'サービスまたは操作が見つかりません', runBusy: '同時に実行できる操作の上限です。少し待ってください', cloneNote: 'git clone（{l}）はリモートと比較しません。git pull で更新してください',
  activity: 'アクティビティ', system: 'システム', proxyOff: 'Proxy は無効です', domains: 'ドメインと証明書', listeners: '待ち受け', routes: 'ルート', noRoutes: 'ルートはまだありません', daysLeft: '残り {n} 日', listening: '待ち受け中', notListening: '停止', proxyProblem: 'Proxy の異常',
  notices: '通知', noNotices: 'Orca の起動後、通知はありません', audit: '監査ログ', noAudit: '記録はまだありません', ok: '成功', fail: '失敗',
  version: 'バージョン', latest: '最新版', engine: 'コンテナエンジン', noEngine: 'コンテナのサービスはありません', containers: 'コンテナ {n} 個', autoStart: '自動起動', restore: '起動時にサービスを復元', ai: 'AI 提案', on: 'オン', off: 'オフ', repos: 'リポジトリ', worktrees: 'worktree {n} 個', wtInit: 'Worktree の初期化',
  aAddRoute: 'ルートを追加', aAddDomain: 'ドメインを追加', aRenew: '証明書を更新', aTls: 'TLS 設定', aLocalCa: 'ローカル CA', aInvestigate: 'agent に調査を依頼', aCheckUpdate: '更新を確認', aEngineStart: 'エンジンを起動', aWtInit: '設定', aRepoAdd: 'このリポジトリを追加', aTurnOn: 'オンにする', aTurnOff: 'オフにする',
  openFull: '全画面 UI', refresh: '再読み込み', loading: '読み込み中', attention: '要対応', services: 'サービス', stacks: 'スタック', projects: 'プロジェクト',
  stoppedTitle: 'devhub は停止中です', noServices: 'サービスはまだありません', noStacks: 'スタックはまだありません',
  running: '実行中', stopped: '停止', starting: '起動中', stopping: '停止処理中', building: 'ビルド中', occupied: 'ポート使用中', partial: '一部実行中', unhealthy: '異常', failed: '起動失敗',
  url: 'URL', worktree: 'Worktree', deps: '依存', claim: '予約', schedule: '次の定時再起動', health: 'ヘルスチェック', env: '環境変数', log: 'ログ', showLog: 'ログを見る',
  newVersion: '新しいバージョン {v}', needRestart: '新しいバージョンを適用するには devhub の再起動が必要です',
  aDebug: 'agent に調査を依頼', aStart: '起動', aStop: '停止', aRestart: '再起動', aRebuild: '再ビルド', aSwitch: 'この worktree に切り替え', aClaim: '予約', aRelease: '予約解除', aEdit: '設定変更',
  aStackStart: 'まとめて起動', aStackStop: 'まとめて停止', aStackEdit: '編集', aStackNew: 'スタックを追加', aUpdate: 'agent に更新を依頼', aStartServer: 'agent に起動を依頼',
  filled: '「{title}」の入力欄に入れました。Enter で送信します', launched: '新しい agent を開いて指示を入力しました。Enter で送信します', agentWaiting: 'agent が返答を待っています。対応してからもう一度押してください', agentNotReady: '新しい agent はまだ準備中です。入力欄が表示されたらもう一度押してください', noWorkspace: '先に Orca で workspace を開いてください', askFailed: '入力できませんでした：{err}',
  p: {
    addRoute: 'devhub で proxy のルートを追加してください：', addDomain: 'devhub で proxy のドメインを追加してください：', renew: 'devhub で proxy の証明書を更新してください', tls: 'devhub で TLS 証明書の設定を変更してください：', localCa: 'devhub でローカル CA に切り替えてください。私が操作する手順があれば示してください',
    investigate: 'devhub でこの状況を調べてください：{n}', checkUpdate: 'devhub plugin check で devhub の新しいバージョンがあるか確認してください', engineStart: 'devhub でコンテナエンジンを起動してください', wtInit: 'devhub でリポジトリ「{n}」の worktree 初期化設定を確認し、変更案を示してください', repoAdd: 'devhub でこのリポジトリをリポジトリ一覧に追加してください',
    autoStartOn: 'devhub server autostart on を実行してください', autoStartOff: 'devhub server autostart off を実行してください', restoreOn: 'devhub server restore on を実行してください', restoreOff: 'devhub server restore off を実行してください', aiOn: 'devhub の AI 提案を有効にしてください（devhub ai enable）。先に同意内容を見せてください', aiOff: 'devhub ai disable を実行してください',
    debug: 'devhub でサービス {n} が失敗している理由を調べてください。状態とログを確認し、原因と直し方を示してください',
    start: 'devhub でサービス {n} を起動してください', stop: 'devhub でサービス {n} を停止してください', restart: 'devhub でサービス {n} を再起動してください', rebuild: 'devhub でサービス {n} のイメージを再ビルドして再起動してください',
    switch: 'devhub でサービス {n} をこの worktree に切り替えて再起動してください', claim: 'devhub でサービス {n} を予約してください。理由：', release: 'devhub でサービス {n} の予約を解除してください', edit: 'devhub でサービス {n} の設定を変更してください：',
    stackStart: 'devhub でスタック「{n}」を起動してください', stackStop: 'devhub でスタック「{n}」を停止してください', stackEdit: 'devhub でスタック「{n}」を編集してください：', stackNew: 'devhub で次のサービスを含むスタックを追加してください：',
    projectStart: 'devhub でプロジェクト「{n}」の全サービスを起動してください', projectStop: 'devhub でプロジェクト「{n}」の全サービスを停止してください',
    update: 'devhub plugin を最新版に更新してください（先に devhub plugin list で更新対象を見せてください）', restartServer: 'devhub server restart で devhub サーバーを再起動して新しいバージョンを適用してください', startServer: 'devhub server start で devhub サーバーを起動してください',
  },
};

const ko = {
  working: '처리 중', upToDate: '최신 버전입니다({l})', hasNew: '새 버전 {v}(현재 {l})', dismiss: '닫기', runFailed: '실행하지 못했습니다: {err}', runUnknown: '서비스 또는 동작을 찾을 수 없습니다', runBusy: '동시에 실행할 수 있는 동작이 가득 찼습니다. 잠시 후 다시 시도하세요', cloneNote: 'git clone({l})은 원격과 비교하지 않습니다. git pull로 업데이트하세요',
  activity: '활동', system: '시스템', proxyOff: 'Proxy가 꺼져 있습니다', domains: '도메인과 인증서', listeners: '수신 대기', routes: '라우트', noRoutes: '아직 라우트가 없습니다', daysLeft: '{n}일 남음', listening: '수신 중', notListening: '수신 안 함', proxyProblem: 'Proxy 문제',
  notices: '알림', noNotices: 'Orca를 시작한 이후 알림이 없습니다', audit: '감사 기록', noAudit: '아직 기록이 없습니다', ok: '성공', fail: '실패',
  version: '버전', latest: '최신 버전', engine: '컨테이너 엔진', noEngine: '컨테이너 서비스가 없습니다', containers: '컨테이너 {n}개', autoStart: '자동 시작', restore: '시작 시 서비스 복원', ai: 'AI 제안', on: '켬', off: '끔', repos: '저장소', worktrees: 'worktree {n}개', wtInit: 'Worktree 초기화',
  aAddRoute: '라우트 추가', aAddDomain: '도메인 추가', aRenew: '인증서 갱신', aTls: 'TLS 설정', aLocalCa: '로컬 CA', aInvestigate: 'agent에게 확인 요청', aCheckUpdate: '업데이트 확인', aEngineStart: '엔진 시작', aWtInit: '설정', aRepoAdd: '이 저장소 추가', aTurnOn: '켜기', aTurnOff: '끄기',
  openFull: '전체 UI', refresh: '새로 고침', loading: '불러오는 중', attention: '처리 필요', services: '서비스', stacks: '스택', projects: '프로젝트',
  stoppedTitle: 'devhub가 꺼져 있습니다', noServices: '아직 서비스가 없습니다', noStacks: '아직 스택이 없습니다',
  running: '실행 중', stopped: '중지', starting: '시작 중', stopping: '중지 중', building: '빌드 중', occupied: '포트 사용 중', partial: '일부 실행', unhealthy: '비정상', failed: '시작 실패',
  url: 'URL', worktree: 'Worktree', deps: '의존', claim: '예약', schedule: '다음 예약 재시작', health: '상태 확인', env: '환경 변수', log: '로그', showLog: '로그 보기',
  newVersion: '새 버전 {v}', needRestart: '새 버전을 적용하려면 devhub를 다시 시작해야 합니다',
  aDebug: 'agent에게 원인 확인 요청', aStart: '시작', aStop: '중지', aRestart: '재시작', aRebuild: '다시 빌드', aSwitch: '이 worktree로 전환', aClaim: '예약', aRelease: '예약 해제', aEdit: '설정 변경',
  aStackStart: '모두 시작', aStackStop: '모두 중지', aStackEdit: '수정', aStackNew: '스택 추가', aUpdate: 'agent에게 업데이트 요청', aStartServer: 'agent에게 시작 요청',
  filled: '“{title}” 입력란에 넣었습니다. Enter를 누르면 전송됩니다', launched: '새 agent를 열고 요청을 입력했습니다. Enter를 누르면 전송됩니다', agentWaiting: 'agent가 응답을 기다리고 있습니다. 처리한 뒤 다시 누르세요', agentNotReady: '새 agent가 아직 준비되지 않았습니다. 입력란이 보이면 다시 누르세요', noWorkspace: '먼저 Orca에서 workspace를 여세요', askFailed: '입력하지 못했습니다: {err}',
  p: {
    addRoute: 'devhub로 proxy 라우트를 추가해 주세요: ', addDomain: 'devhub로 proxy 도메인을 추가해 주세요: ', renew: 'devhub로 proxy 인증서를 갱신해 주세요', tls: 'devhub로 TLS 인증서 설정을 바꿔 주세요: ', localCa: 'devhub로 로컬 CA로 전환해 주세요. 제가 직접 해야 할 단계가 있으면 알려 주세요',
    investigate: 'devhub로 이 상황을 확인해 주세요: {n}', checkUpdate: 'devhub plugin check로 devhub 새 버전이 있는지 확인해 주세요', engineStart: 'devhub로 컨테이너 엔진을 시작해 주세요', wtInit: 'devhub로 저장소 "{n}"의 worktree 초기화 설정을 확인하고 변경안을 알려 주세요', repoAdd: 'devhub로 이 저장소를 저장소 목록에 추가해 주세요',
    autoStartOn: 'devhub server autostart on을 실행해 주세요', autoStartOff: 'devhub server autostart off를 실행해 주세요', restoreOn: 'devhub server restore on을 실행해 주세요', restoreOff: 'devhub server restore off를 실행해 주세요', aiOn: 'devhub의 AI 제안을 켜 주세요(devhub ai enable). 먼저 동의 내용을 보여 주세요', aiOff: 'devhub ai disable을 실행해 주세요',
    debug: 'devhub로 서비스 {n}이(가) 실패하는 이유를 확인해 주세요. 상태와 로그를 보고 원인과 해결 방법을 알려 주세요',
    start: 'devhub로 서비스 {n}을(를) 시작해 주세요', stop: 'devhub로 서비스 {n}을(를) 중지해 주세요', restart: 'devhub로 서비스 {n}을(를) 재시작해 주세요', rebuild: 'devhub로 서비스 {n}의 이미지를 다시 빌드하고 재시작해 주세요',
    switch: 'devhub로 서비스 {n}을(를) 이 worktree로 전환하고 재시작해 주세요', claim: 'devhub로 서비스 {n}을(를) 예약해 주세요. 이유: ', release: 'devhub로 서비스 {n}의 예약을 해제해 주세요', edit: 'devhub로 서비스 {n}의 설정을 바꿔 주세요: ',
    stackStart: 'devhub로 스택 "{n}"을(를) 시작해 주세요', stackStop: 'devhub로 스택 "{n}"을(를) 중지해 주세요', stackEdit: 'devhub로 스택 "{n}"을(를) 수정해 주세요: ', stackNew: 'devhub로 다음 서비스를 포함하는 스택을 추가해 주세요: ',
    projectStart: 'devhub로 프로젝트 "{n}"의 모든 서비스를 시작해 주세요', projectStop: 'devhub로 프로젝트 "{n}"의 모든 서비스를 중지해 주세요',
    update: 'devhub plugin을 최신 버전으로 업데이트해 주세요(먼저 devhub plugin list로 대상을 보여 주세요)', restartServer: 'devhub server restart로 devhub 서버를 재시작해 새 버전을 적용해 주세요', startServer: 'devhub server start로 devhub 서버를 시작해 주세요',
  },
};

export const STRINGS = { 'zh-TW': zh, en, ja, ko };

/** 語系 → STRINGS 的鍵；中文一律用正體。 */
export function pickLang(locale) {
  const l = String(locale ?? '').toLowerCase();
  return l.startsWith('zh') ? 'zh-TW' : l.startsWith('ja') ? 'ja' : l.startsWith('ko') ? 'ko' : 'en';
}

/** 這個語系的文字。 */
export const strings = (locale) => STRINGS[pickLang(locale)];

/** `{key}` 代換。 */
export const fill = (text, params = {}) => text.replace(/\{(\w+)\}/g, (_, k) => params[k] ?? '');
