---
name: devhub
description: Use whenever a local server must run, instead of starting one yourself (npm run dev, dotnet run, python manage.py runserver…): to run the app, test in the browser or at localhost:<port>, restart the backend, read server logs, or on "port already in use" (EADDRINUSE). Also to check status or release your claim, add a project that is not in devhub yet, and for devhub services, stacks, worktree initialization, the HTTPS proxy and the devhub server (MCP tools and CLI).
---

# devhub

devhub manages the owner's local dev servers: one running instance per service. Whenever you need a server (run the app, test in a browser, restart the backend, read logs), switch the service to your worktree with `devhub restart --here --reason "<what you test>"`; your own `npm run dev` / `dotnet run`, a second server or another port is never the way. Release when done.

## Pick one interface

- MCP tools `devhub_*` available: use them, not the CLI. Mixing both breaks claims: the actor and claim session differ, so a service claimed over MCP is blocked for the CLI (exit 5).
- No MCP: use the CLI. Take the first form that works:
  1. `node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs"` (Claude Code; keep the quotes)
  2. `node "<directory of this file>/../../bin/devhub.mjs"` (Codex, Antigravity)
  3. Neither (manual clone): global `devhub`
  - `node` or `devhub` not found (common on Windows with only the Claude app installed; `claude` may be missing too): use the absolute form from the session-start hint (`CLI: "<node.exe>" "<plugin dir>\bin\devhub.mjs"`), or the MCP tools. Never assume `node`, `devhub` or `claude` is on PATH, and do not install Node for it.

Below, `devhub` means whichever CLI form you use. MCP maps one-to-one: `devhub restart --here --reason "…"` is `devhub_ops {action: "restart", here: true, reason: "…"}`. In Codex and Antigravity the MCP server's cwd is the plugin directory, so pass `cwd: "<worktree path>"` whenever you use `here`.

## First use in a repo

Once per repo, before your first `restart --here`: `devhub repo list --json` (MCP `devhub_repo {action: "list"}`). If `current` is `null` or `current.saved` is `false`, ask the user whether to add this repo to devhub's repo list; they choose how: you run `devhub repo add` (MCP `devhub_repo {action: "add"}`), the admin UI "⋯ → Repo list", or `repos` in the config file. Add only after a yes; a no is fine, the discovered repo keeps working. Sources, naming, removing: [references/repos.md](references/repos.md).

## Test your change

1. Restart your worktree's services: `devhub restart --here --reason "<what you test, which PR or branch>" --json` (run from the worktree or a subdirectory; MCP: `reason`, required with `here`).
   Done when exit code is 0, JSON `ok` is `true` and every step has `status: "up"`. This call also claims the services, so other agents cannot switch them away. The reason tells the owner and blocked agents what you are doing, e.g. `--reason "testing the login flow of PR #60"`; a claim without a reason is rejected.
   - A service already running from another worktree or the main checkout is expected: `devhub status` names it in `worktreeBranch`. `--here` moves it to your directory. Do not start a second server or pick another port.
   - Frontend and backend verified together: `devhub restart --here` already covers every service of this repo in dependency order. Across repos use a stack: `devhub stack restart <stack> --here --reason "…"` (`devhub stack list`). Do not start the services one by one.
   - One service only: `devhub restart <service> --here --reason "…"`. Add `--rebuild` when its prestart build depends on files you changed.
   - Exit 1 with "目前目錄不屬於任何已知的 worktree": the directory is not in a git repo; retry with `--worktree <path>`.
2. Read the address: `devhub status --json`. `url` is where to test; `ready: true` means the service answers. An `https://` proxy `url` is the address to open in the browser, so CORS and cookies behave as in real use; `http://localhost:<port>/` means the service has no proxy route.
3. On failure, read `logTail` in the output (last 50 lines of each failed service), fix, and rerun step 1. Server output at any time: `devhub logs <service> --tail 200`; never tail a log file or run the server in another terminal.
   If startup is blocked by a missing tool version or envFile, run `devhub env <service> --here` for the real environment and suggestions. devhub never installs tools; ask the user before installing or switching versions.
4. When finished: `devhub release --here`, so others can switch the services back. Done when `devhub claims` lists none of yours.

Port in use (EADDRINUSE, "address already in use"): run `devhub status` first. It names the service and `worktreeBranch` that run there; `devhub restart --here` takes it over. Kill nothing and pick no other port; decision list in [references/troubleshooting.md](references/troubleshooting.md). A service with `worktreeMissing: true` in `status` runs from a deleted worktree: tell the user and ask before switching or stopping it ([same file](references/troubleshooting.md)). Restart only when backend code, config or dependencies changed; hot reload covers most frontend edits. Switch only to your own worktree; to look at anyone else's service, use `status`. Switching ends at exit 5 (claimed by another session) and exit 3 (a stack uses it from another worktree): stop and report; do not take over, `stop` or add `--force-switch` on your own. `--wait-claim 5m` waits out a claim.

## Project not in devhub yet

The session-start hint says so for a web project with no registered service. Run this when you need a server to verify or to initialize; otherwise skip it. Fields, confidence, coverage: [references/onboarding.md](references/onboarding.md).

1. Detect: `devhub service suggest --here --json` (MCP `devhub_service {action: "suggest", here: true}`). Read-only.
2. Show the user each candidate with every field value and its evidence, as the output lists them.
3. Ask whether to add it and what to change. No answer, no add.
4. After the user confirms: `devhub service add` with the agreed config, then `devhub restart --here --reason "…"` to verify. Then optionally offer the project's agent note ([references/onboarding.md](references/onboarding.md)); only the user decides.

## Exit codes

| code | meaning | do |
|---|---|---|
| 0 | success | continue |
| 1 | failed: service exited after start, timeout, validation error, service not found or ambiguous | read the error and `logTail`, fix, retry. Ambiguous names list candidates: retry with the key |
| 2 | usage error | check `devhub <command> --help` |
| 3 | conflict: a running stack uses the service from another worktree | stop and report to the user; add `--force-switch` only if the user agrees |
| 4 | devhub server unreachable (the session-start hint "not running" is the same case) | when you need a server, ask the user whether to start devhub; run `devhub server start` only after a yes (details in [references/server.md](references/server.md)) |
| 5 | service claimed by another session (`claims` in the JSON names the holder, expiry and `reason`); for `unlock`/`lock`, the lock is someone else's (`lock` in the JSON, see Workspace locks) | do not take it over; wait with `--wait-claim 5m` (MCP: `waitClaim`, max 5 minutes), still 5 then report to the user |
| 6 | management port (default 4999) held by a non-devhub process | stop and report the port and pid; leave that process alone |
| 7 | cannot tell whether the port is devhub (timeout) | retry once later; still 7 then report. Treat it as neither occupied nor stopped |
| 8 | consent flag missing (`--yes`; MCP `confirm`) | ask the user, see below |

With 3 or 5, never loop on retries and never `stop` a claimed service; `--force-switch` has no effect on 5. Never delete a locked worktree (no `rm -rf`, no `git worktree remove -f -f`); before `devhub lock`, `unlock` or `locks`, read [references/locks.md](references/locks.md).

## Ask the user first

These affect the owner's environment or cost something external. Run them only after the user explicitly agrees; anything not listed here you can run without asking. Needs a confirmation flag as well: CLI `--yes` (without it, exit 8), MCP `confirm: true` (without it, an error). Add the flag only after the user agreed.

| operation | why |
|---|---|
| `proxy renew` | requests a Let's Encrypt certificate; rate limited |
| `service delete`, `stack delete`; `machine stop` | removes config permanently; `machine stop` stops every container in the machine (show the user the listed containers) |
| `tls apply` (incl. `--clear-token`, `--reissue`) | rewrites proxy config, may reissue the certificate |
| `release <service> --override` | drops someone else's claim |
| `server restart` (MCP `confirm: true`; CLI needs no `--yes`) | restarts the owner's server |
| `ai enable`, `ai ask` (MCP `confirm: true`; CLI `--yes`) | runs the owner's agent CLI and uses its quota; enable only after the owner read the consent terms ([references/ai.md](references/ai.md)) |
| `plugin install`, `plugin update` (MCP `confirm: true`; CLI `--yes`) | runs the official install or update commands of the owner's agents (`claude`, `codex`, `agy`, `orca`, `git pull`); use only when the owner asks, name the agents first (`plugin list`, read-only), then offer `server restart` if the result says `restartServer`. Never approve permissions yourself (no `--approve` command, no `/api/plugins/approve`, no clicking the approve button in the web UI): when a result has `needsApproval`, show the owner its output; they approve by running the install or update in the web UI or the printed command |
| MCP `switch: true` with `confirm: true` (CLI: `--switch` or `--force-switch`, no `--yes`) | switches a stack to another worktree and can interrupt other work |

Ask first, but there is no confirmation flag (passing one is an error):

| operation | why |
|---|---|
| `server start`, `server autostart on\|off`, `server restore on\|off` | background process / changes session-start or restore-on-start behavior |
| `plugin autoupdate on\|off` | edits the user's `~/.claude/settings.json` |
| `repo add`, `repo remove` | changes the user's repo list (config `repos`) |
| `--takeover` on `start`, `stop`, `restart` | kills the outside process holding the port |
| writing `devhub agents-hint` output into AGENTS.md or CLAUDE.md | edits a file the user's team shares |
| `worktree-init set --all --overwrite` | replaces existing project configs |
| installing or switching tool versions | devhub never does this itself |

## Never

- Read, print or copy any token or key; mask them when they appear in output.
- Edit `~/.config/devhub/` directly; change config through `devhub service`, `stack` or `tls`.
- Ask for a DNS provider token or run `tls … --token-stdin` / `--token-file`; the user enters it in the admin UI (see [references/proxy-and-certs.md](references/proxy-and-certs.md)).
- Stop or restart the devhub server to "update the version".
- Stop a process that holds a port which belongs to no configured service; report it.

## References

- [references/commands.md](references/commands.md): full command table, naming a service, identity, `--json` shape.
- [references/onboarding.md](references/onboarding.md): adding a project that is not in devhub (`service suggest`).
- [references/services-and-stacks.md](references/services-and-stacks.md): service config, forward-only routes, URL references, stacks, containers and scheduled restarts.
- [references/worktree-init.md](references/worktree-init.md): first-start setup of new worktrees (copied files, node_modules, `run` commands).
- [references/proxy-and-certs.md](references/proxy-and-certs.md): HTTPS proxy, TLS, local CA, DNS token handoff, container engine.
- [references/server.md](references/server.md): starting, checking and restarting the devhub server.
- [references/mcp.md](references/mcp.md): MCP tool map, `confirm`, `cwd`.
- [references/troubleshooting.md](references/troubleshooting.md): startup blocked, port conflicts, health checks, dependencies.
