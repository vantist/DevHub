#!/usr/bin/env node
// devhub CLI 進入點（npm link 後即為全域指令 devhub）；邏輯在 ../cli.mjs。
import { main } from '../src/cli/cli.mjs';

process.exitCode = await main(process.argv.slice(2));
