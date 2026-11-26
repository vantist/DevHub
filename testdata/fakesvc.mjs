// 假服務：listen port。mode=ignore 忽略 SIGTERM；mode=slow 收到 SIGTERM 後延遲 delay 秒才退出。
import net from 'node:net';
const [, , mode, port, delay = '5'] = process.argv;
const srv = net.createServer((s) => s.end()).listen(Number(port), '127.0.0.1');
if (mode === 'ignore') process.on('SIGTERM', () => {});
else process.on('SIGTERM', () => setTimeout(() => { srv.close(); process.exit(0); }, Number(delay) * 1000));
setInterval(() => {}, 1000);
