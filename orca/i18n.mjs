// 側欄 panel 的文字與「丟給 agent」的指令；panel 用 Orca 的介面語言挑一份。

const zh = {
  openFull: '完整介面', refresh: '重新整理', loading: '讀取中', attention: '要處理', services: '服務', stacks: '組合', projects: '專案',
  stoppedTitle: 'devhub 未執行', noServices: '還沒有服務', noStacks: '還沒有組合',
  running: '執行中', stopped: '停止', starting: '啟動中', stopping: '停止中', building: '建置中', occupied: 'port 被占用', partial: '部分執行', unhealthy: '不健康', failed: '啟動失敗',
  url: '網址', worktree: 'Worktree', deps: '依賴', claim: '保留', schedule: '下次定時重啟', health: '健康檢查', env: '環境變數', log: 'Log', showLog: '看 Log',
  newVersion: '有新版 {v}', needRestart: '新版已安裝，要重啟 devhub',
  aDebug: '請 agent 查錯', aStart: '啟動', aStop: '停止', aRestart: '重啟', aRebuild: '重建', aSwitch: '切到此 worktree', aClaim: '保留', aRelease: '解除保留', aEdit: '改設定',
  aStackStart: '整組啟動', aStackStop: '整組停止', aStackEdit: '修改', aStackNew: '新增組合', aUpdate: '請 agent 更新', aStartServer: '請 agent 啟動',
  filled: '已填進「{title}」的輸入框，按 Enter 送出', launched: '開了新的 agent 並填好指令，按 Enter 送出', agentWaiting: 'agent 正在等你回覆，處理完再按一次', agentNotReady: '新的 agent 還沒就緒，等它出現輸入框後再按一次', noWorkspace: '先在 Orca 打開一個 workspace', askFailed: '填不進去：{err}',
  p: {
    debug: '用 devhub 查服務 {n} 為什麼失敗：看狀態與 Log，找出原因並提出修法',
    start: '用 devhub 啟動服務 {n}', stop: '用 devhub 停止服務 {n}', restart: '用 devhub 重啟服務 {n}', rebuild: '用 devhub 重建服務 {n} 的映像並重啟',
    switch: '用 devhub 把服務 {n} 切到目前這個 worktree 並重啟', claim: '用 devhub 保留服務 {n}，原因：', release: '用 devhub 解除服務 {n} 的保留', edit: '用 devhub 修改服務 {n} 的設定：',
    stackStart: '用 devhub 啟動組合「{n}」', stackStop: '用 devhub 停止組合「{n}」', stackEdit: '用 devhub 修改組合「{n}」：', stackNew: '用 devhub 新增一個組合，包含這些服務：',
    projectStart: '用 devhub 啟動專案「{n}」的所有服務', projectStop: '用 devhub 停止專案「{n}」的所有服務',
    update: '把 devhub plugin 更新到最新版（先用 devhub plugin list 列出要更新哪些給我確認）', restartServer: '用 devhub server restart 重啟 devhub 伺服器套用新版', startServer: '用 devhub server start 啟動 devhub 伺服器',
  },
};

const en = {
  openFull: 'Full UI', refresh: 'Refresh', loading: 'Loading', attention: 'Needs attention', services: 'Services', stacks: 'Stacks', projects: 'Projects',
  stoppedTitle: 'devhub is not running', noServices: 'No services yet', noStacks: 'No stacks yet',
  running: 'Running', stopped: 'Stopped', starting: 'Starting', stopping: 'Stopping', building: 'Building', occupied: 'Port in use', partial: 'Partly running', unhealthy: 'Unhealthy', failed: 'Failed to start',
  url: 'URL', worktree: 'Worktree', deps: 'Depends on', claim: 'Claim', schedule: 'Next scheduled restart', health: 'Health check', env: 'Environment', log: 'Log', showLog: 'Show log',
  newVersion: 'Version {v} is available', needRestart: 'New version installed; devhub needs a restart',
  aDebug: 'Ask agent to debug', aStart: 'Start', aStop: 'Stop', aRestart: 'Restart', aRebuild: 'Rebuild', aSwitch: 'Switch to this worktree', aClaim: 'Claim', aRelease: 'Release', aEdit: 'Edit settings',
  aStackStart: 'Start all', aStackStop: 'Stop all', aStackEdit: 'Edit', aStackNew: 'New stack', aUpdate: 'Ask agent to update', aStartServer: 'Ask agent to start',
  filled: 'Typed into “{title}”. Press Enter to send', launched: 'Opened a new agent and typed the request. Press Enter to send', agentWaiting: 'The agent is waiting for your answer. Reply, then press again', agentNotReady: 'The new agent is not ready yet. Press again once its input box appears', noWorkspace: 'Open a workspace in Orca first', askFailed: 'Could not type it: {err}',
  p: {
    debug: 'Use devhub to find out why service {n} is failing: check its status and log, find the cause and propose a fix',
    start: 'Use devhub to start service {n}', stop: 'Use devhub to stop service {n}', restart: 'Use devhub to restart service {n}', rebuild: 'Use devhub to rebuild the image of service {n} and restart it',
    switch: 'Use devhub to switch service {n} to this worktree and restart it', claim: 'Use devhub to claim service {n}. Reason: ', release: 'Use devhub to release the claim on service {n}', edit: 'Use devhub to change the settings of service {n}: ',
    stackStart: 'Use devhub to start stack "{n}"', stackStop: 'Use devhub to stop stack "{n}"', stackEdit: 'Use devhub to edit stack "{n}": ', stackNew: 'Use devhub to create a stack with these services: ',
    projectStart: 'Use devhub to start every service of project "{n}"', projectStop: 'Use devhub to stop every service of project "{n}"',
    update: 'Update the devhub plugin to the latest version (first run devhub plugin list and show me what will be updated)', restartServer: 'Run devhub server restart to apply the new devhub version', startServer: 'Run devhub server start to start the devhub server',
  },
};

const ja = {
  openFull: '全画面 UI', refresh: '再読み込み', loading: '読み込み中', attention: '要対応', services: 'サービス', stacks: 'スタック', projects: 'プロジェクト',
  stoppedTitle: 'devhub は停止中です', noServices: 'サービスはまだありません', noStacks: 'スタックはまだありません',
  running: '実行中', stopped: '停止', starting: '起動中', stopping: '停止処理中', building: 'ビルド中', occupied: 'ポート使用中', partial: '一部実行中', unhealthy: '異常', failed: '起動失敗',
  url: 'URL', worktree: 'Worktree', deps: '依存', claim: '予約', schedule: '次の定時再起動', health: 'ヘルスチェック', env: '環境変数', log: 'ログ', showLog: 'ログを見る',
  newVersion: '新しいバージョン {v}', needRestart: '新しいバージョンを適用するには devhub の再起動が必要です',
  aDebug: 'agent に調査を依頼', aStart: '起動', aStop: '停止', aRestart: '再起動', aRebuild: '再ビルド', aSwitch: 'この worktree に切り替え', aClaim: '予約', aRelease: '予約解除', aEdit: '設定変更',
  aStackStart: 'まとめて起動', aStackStop: 'まとめて停止', aStackEdit: '編集', aStackNew: 'スタックを追加', aUpdate: 'agent に更新を依頼', aStartServer: 'agent に起動を依頼',
  filled: '「{title}」の入力欄に入れました。Enter で送信します', launched: '新しい agent を開いて指示を入力しました。Enter で送信します', agentWaiting: 'agent が返答を待っています。対応してからもう一度押してください', agentNotReady: '新しい agent はまだ準備中です。入力欄が表示されたらもう一度押してください', noWorkspace: '先に Orca で workspace を開いてください', askFailed: '入力できませんでした：{err}',
  p: {
    debug: 'devhub でサービス {n} が失敗している理由を調べてください。状態とログを確認し、原因と直し方を示してください',
    start: 'devhub でサービス {n} を起動してください', stop: 'devhub でサービス {n} を停止してください', restart: 'devhub でサービス {n} を再起動してください', rebuild: 'devhub でサービス {n} のイメージを再ビルドして再起動してください',
    switch: 'devhub でサービス {n} をこの worktree に切り替えて再起動してください', claim: 'devhub でサービス {n} を予約してください。理由：', release: 'devhub でサービス {n} の予約を解除してください', edit: 'devhub でサービス {n} の設定を変更してください：',
    stackStart: 'devhub でスタック「{n}」を起動してください', stackStop: 'devhub でスタック「{n}」を停止してください', stackEdit: 'devhub でスタック「{n}」を編集してください：', stackNew: 'devhub で次のサービスを含むスタックを追加してください：',
    projectStart: 'devhub でプロジェクト「{n}」の全サービスを起動してください', projectStop: 'devhub でプロジェクト「{n}」の全サービスを停止してください',
    update: 'devhub plugin を最新版に更新してください（先に devhub plugin list で更新対象を見せてください）', restartServer: 'devhub server restart で devhub サーバーを再起動して新しいバージョンを適用してください', startServer: 'devhub server start で devhub サーバーを起動してください',
  },
};

const ko = {
  openFull: '전체 UI', refresh: '새로 고침', loading: '불러오는 중', attention: '처리 필요', services: '서비스', stacks: '스택', projects: '프로젝트',
  stoppedTitle: 'devhub가 꺼져 있습니다', noServices: '아직 서비스가 없습니다', noStacks: '아직 스택이 없습니다',
  running: '실행 중', stopped: '중지', starting: '시작 중', stopping: '중지 중', building: '빌드 중', occupied: '포트 사용 중', partial: '일부 실행', unhealthy: '비정상', failed: '시작 실패',
  url: 'URL', worktree: 'Worktree', deps: '의존', claim: '예약', schedule: '다음 예약 재시작', health: '상태 확인', env: '환경 변수', log: '로그', showLog: '로그 보기',
  newVersion: '새 버전 {v}', needRestart: '새 버전을 적용하려면 devhub를 다시 시작해야 합니다',
  aDebug: 'agent에게 원인 확인 요청', aStart: '시작', aStop: '중지', aRestart: '재시작', aRebuild: '다시 빌드', aSwitch: '이 worktree로 전환', aClaim: '예약', aRelease: '예약 해제', aEdit: '설정 변경',
  aStackStart: '모두 시작', aStackStop: '모두 중지', aStackEdit: '수정', aStackNew: '스택 추가', aUpdate: 'agent에게 업데이트 요청', aStartServer: 'agent에게 시작 요청',
  filled: '“{title}” 입력란에 넣었습니다. Enter를 누르면 전송됩니다', launched: '새 agent를 열고 요청을 입력했습니다. Enter를 누르면 전송됩니다', agentWaiting: 'agent가 응답을 기다리고 있습니다. 처리한 뒤 다시 누르세요', agentNotReady: '새 agent가 아직 준비되지 않았습니다. 입력란이 보이면 다시 누르세요', noWorkspace: '먼저 Orca에서 workspace를 여세요', askFailed: '입력하지 못했습니다: {err}',
  p: {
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
