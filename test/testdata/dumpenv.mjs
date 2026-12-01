// 把自己的環境變數（NAME=value，每行一個）寫到第一個參數的檔案：取代 POSIX 的 `env > file`，Windows 的 cmd.exe 沒有 env 指令。
import fs from 'node:fs';
fs.writeFileSync(process.argv[2], Object.entries(process.env).map(([k, v]) => `${k}=${v}`).join('\n'));
