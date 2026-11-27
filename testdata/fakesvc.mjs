// 假服務：listen port。mode=ignore 忽略 SIGTERM；mode=slow 收到 SIGTERM 後延遲 delay 秒才退出。
// mode=http：GET /health 回傳 delay 參數所指檔案內的狀態碼（檔案不存在＝200），其他路徑 404，用於健康檢查測試。
import net from 'node:net';
import http from 'node:http';
import fs from 'node:fs';
const [, , mode, port, delay = '5'] = process.argv;
const srv = mode === 'http'
  ? http.createServer((req, res) => {
    let code = 200;
    try { code = Number(fs.readFileSync(delay, 'utf8').trim()); } catch { /* 沒有檔案＝健康 */ }
    res.statusCode = req.url === '/health' ? code : 404;
    res.end('x');
  }).listen(Number(port), '127.0.0.1')
  : net.createServer((s) => s.end()).listen(Number(port), '127.0.0.1');
if (mode === 'ignore') process.on('SIGTERM', () => {});
else if (mode === 'http') process.on('SIGTERM', () => { srv.close(); process.exit(0); });
else process.on('SIGTERM', () => setTimeout(() => { srv.close(); process.exit(0); }, Number(delay) * 1000));
setInterval(() => {}, 1000);
