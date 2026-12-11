# @vantist/devhub

One-command installer for the [devhub](https://github.com/vantist/DevHub) agent plugin.

```sh
npx @vantist/devhub install            # every agent CLI found on PATH
npx @vantist/devhub install --claude   # only Claude Code (also --codex, --agy)
npx @vantist/devhub install --orca     # Orca plugin (only when asked for)
npx @vantist/devhub install --dry-run  # print the commands, run nothing
npx @vantist/devhub update
npx @vantist/devhub uninstall
```

It looks for `claude`, `codex` and `agy` (Antigravity) on PATH and runs each agent's own plugin commands:

| Agent | install |
|---|---|
| Claude Code | `claude plugin marketplace add vantist/DevHub` then `claude plugin install devhub@devhub` |
| Codex | `codex plugin marketplace add vantist/DevHub` then `codex plugin add devhub@devhub` |
| Antigravity | `agy plugin install https://github.com/vantist/DevHub` |
| Orca (`--orca`) | `orca plugin install vantist/DevHub` (`orca-ide` on Linux); Orca asks you to approve it |

It edits no agent config file, has no dependencies and no install scripts. Agents that are not found are skipped. Exit code is 0 on success, 1 when a command fails or no agent is found, 2 on a bad argument.

Docs: <https://devhub.vantist.dev/docs/getting-started/>
