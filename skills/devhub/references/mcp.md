# MCP tools

Use MCP when the client has the `devhub` server (the plugin registers it in Claude Code, Codex and Antigravity). The CLI is the fallback: no MCP, MCP not connected, or something MCP deliberately omits (`logs --follow`, `service show --reveal`). Do not mix the two in one task (see SKILL.md).

Each tool covers one category; the `action` argument picks the operation. Parameters and required fields are in each tool's description. Full CLI/MCP mapping: [docs/cli-parity.md](../../../docs/cli-parity.md).

| tool | actions |
|---|---|
| `devhub_ops` | start, stop, restart, rebuild |
| `devhub_observe` | status, logs, env, worktrees, audit |
| `devhub_claim` | claim, renew, release, list |
| `devhub_lock` | lock, unlock, list (unlock with `override` only after judging the lock message; otherwise ask the user) |
| `devhub_project` | list, start, restart, stop |
| `devhub_repo` | list, add, remove |
| `devhub_stack` | list, show, create, update, rename, delete, start, restart, stop |
| `devhub_service` | list, show, add, update, delete, select, suggest, restart-at, containers, import-container |
| `devhub_worktree_init` | show, suggest, set, apply |
| `devhub_proxy` | status, rebind, renew, logs |
| `devhub_tls` | show, test, apply |
| `devhub_ca` | path, trust |
| `devhub_machine` | status, start, stop |
| `devhub_server` | status, start, stop, restart, autostart, restore, proxy-admin |
| `devhub_config` | path, export |
| `devhub_plugin` | check, list, update, autoupdate |
| `devhub_ai` | status, enable, disable, revoke, ask (see [ai.md](ai.md)) |

`devhub agents-hint` is CLI only (plain text for a human to paste).

Old names (`devhub_status`, `devhub_restart`, `devhub_start`, `devhub_stop`, `devhub_release`, `devhub_claims`, `devhub_env`, `devhub_logs`) still work.

## Rules

- `confirm: true` applies only where the "Ask the user first" table in SKILL.md lists it (`proxy renew`, deletes, `machine stop`, `tls apply`, `release` with `override`, `server restart`, `plugin update`, `ai enable`, `ai ask`, and `switch: true`). Send it only after the user agreed; without it the call returns an error with `needsConfirm: true` (exit code 8). Actions without a confirmation flag (`server start`, `autostart`, `plugin autoupdate`) reject `confirm`: ask the user first, then call without it. MCP has no `forceSwitch`.
- `here: true` resolves the worktree from `cwd`. Codex and Antigravity start the MCP server in the plugin directory, so pass `cwd: "<project or worktree path>"` with every `here`.
- `reason` is required on `devhub_claim` claim and on `devhub_ops` start/restart with `here`: one sentence on what you are doing and which PR or branch (e.g. "testing the login flow of PR #60"). Without it the call errors.
- `waitClaim` waits up to 5 minutes for another session's claim; keep it at or under 120 seconds so it stays below the client's call timeout.
- Results are the CLI's JSON plus `exitCode`; `isError` is true when `exitCode` is not 0. The exit code table in SKILL.md applies unchanged.
