#!/usr/bin/env node
// npx @vantist/devhub [install|update|uninstall]：見 ../src/installer.mjs
import { main } from '../src/installer.mjs';

process.exitCode = await main(process.argv.slice(2));
