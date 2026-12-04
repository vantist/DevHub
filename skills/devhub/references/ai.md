# AI suggestions (`devhub ai`)

Off by default. When the owner enabled it, devhub can ask a local agent CLI (Claude Code, Codex or Antigravity) a config question and return an explanation plus proposed service/stack changes. You are already an agent: you rarely need this. Use it only when the owner asks for it.

| command | MCP | notes |
|---|---|---|
| `devhub ai status` | `devhub_ai status` | read-only: enabled, agent in use, which agent started devhub, detected CLIs (installed, version, supported), consents |
| `devhub ai enable [--agent claude\|codex\|antigravity] --yes` | `devhub_ai enable` + `confirm` | shows the consent terms; never run it on your own. Read the terms to the owner and wait for an explicit yes |
| `devhub ai disable` | `devhub_ai disable` | consents are kept |
| `devhub ai revoke [--agent …]` | `devhub_ai revoke` | removes the consent; turns the feature off when it is the active agent |
| `devhub ai ask "<question>" [--service <s> \| --stack <n> \| --proxy] [--here \| --worktree <path>] [--history <file\|->] --yes` | `devhub_ai ask` + `confirm` (+ `history`) | sends the question and the redacted config (env values never sent); uses the agent's quota. Waits up to 5 minutes |

- Every call except `status` fails with 403 (`aiDisabled`, `aiNotConsented`) until the owner enabled it and consented for that agent. Do not work around it.
- The agent runs read-only with no tools that write or execute; its working directory is the related project (`--here`/`--worktree` must be a known worktree) or an empty temp directory.
- Its only MCP server is `devhub mcp --read-only` (status, log tails, masked config, worktrees; no writes). Every other MCP server is off. Antigravity is isolated with a temporary config directory; a version where that does not work is refused (`aiNoMcpIsolation`): update `agy` or use Claude Code or Codex.
- Follow-ups: pass the earlier turns as `--history` (JSON `[{"question","answer"}]`, oldest first) or MCP `history`; the server keeps the last 6 turns (~8000 chars) and masks secrets. You keep the conversation; the server does not.
- Results are suggestions only. Show the owner each change; apply only after they agree, with `devhub service add/update` or `devhub stack create/update`.
- One question at a time (409 `aiBusy`), at most 10 per 10 minutes (429), 5-minute timeout. Not installed, too old or not logged in: the error names the CLI to install, update or log in to.
- The management API needs no token by default; recommend `devhub server token on` when the owner enables AI suggestions.
