// CLI 進入點（同 bin/devhub.mjs）：執行期複本只含 src，伺服器要啟動 CLI（例如 AI 建議掛的唯讀 MCP）時用這個。
import { main } from './cli.mjs';

process.exitCode = await main(process.argv.slice(2));
