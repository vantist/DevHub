// 假服務：listen port。mode=ignore 忽略 SIGTERM；mode=slow 收到 SIGTERM 後延遲 delay 秒才退出。
// mode=http：GET /health 回傳 delay 參數所指檔案內的狀態碼（檔案不存在＝200），其他路徑 404，用於健康檢查測試。
import net from 'node:net';
import http from 'node:http';
import fs from 'node:fs';
// mode=late：delay 參數所指的檔案出現後才開始 listen（由測試控制何時就緒），SIGTERM 立即退出。
const [, , mode, port, delay = '5'] = process.argv;
if (mode === 'late') while (!fs.existsSync(delay)) await new Promise((r) => setTimeout(r, 100));
let code = 200;
// 有 FAKESVC_OWNER 時，連線回覆「標記 pid」：測試要終止服務前用它確認 port 上的是自己啟動的程序。
const owner = process.env.FAKESVC_OWNER;
const srv = mode === 'http'
  ? http.createServer((req, res) => {
    // 讀到改寫中的空檔案時沿用上次的狀態碼：writeHead(0) 會丟例外讓假服務整個結束。
    try { code = Number(fs.readFileSync(delay, 'utf8').trim()) || code; } catch { code = 200; /* 沒有檔案＝健康 */ }
    res.statusCode = req.url === '/health' ? code : 404;
    res.end('x');
  }).listen(Number(port), '127.0.0.1')
  : net.createServer((s) => { s.on('error', () => {}); s.end(owner ? `${owner} ${process.pid}` : undefined); }).listen(Number(port), '127.0.0.1');
if (mode === 'ignore') process.on('SIGTERM', () => {});
else if (mode === 'http' || mode === 'late') process.on('SIGTERM', () => { srv.close(); process.exit(0); });
else process.on('SIGTERM', () => setTimeout(() => { srv.close(); process.exit(0); }, Number(delay) * 1000));
setInterval(() => {}, 1000);
