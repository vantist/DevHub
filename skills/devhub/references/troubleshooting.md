# Troubleshooting

## A service will not start

1. Read `logTail` from the failed call, or `devhub logs <service> --tail 200`.
2. `devhub env <service> --here` shows the real cwd, environment variables, envFile, tool-version checks and readiness probe. Missing tool version or envFile: report it to the user. devhub does not install tools.
3. `dependsOn` not ready: the call exits 1 and names the dependency. Start that service first (stacks and projects order this automatically).
4. Prestart build outdated: `devhub restart <service> --here --rebuild --reason "…"`.

## Readiness

`ready` is the single readiness flag in `status`. Services with a `healthcheck` (containers: `readyCmd`) also report `health` (`starting`, `healthy`, `unhealthy`) and `healthError`. Wait for `ready: true` before testing the address.

## Port problems

- Port held by an external process: `external: true` in `status`. Stopping or taking over needs `--takeover`, which kills the holder; use it only when you know the holder is stale, otherwise report it.
- Port belongs to no configured service: report only.
- System processes are never touched.
- A service stuck in "stopping": `devhub stop <service> --force`.

## Worktree resolution

`--here` needs the directory to be inside a git repo. devhub reads worktrees with git (Orca only adds names) and discovers your repo on the first call, so a plain git worktree works. Exit 1 ("目前目錄不屬於任何已知的 worktree") means the directory is not in a git repo devhub can read: pass `--worktree <path>`, or add the repo ([repos.md](repos.md)). `devhub worktrees --refresh` re-reads the list without the cache.

## A service runs from a deleted worktree

`devhub status` marks it (`worktreeMissing: true`, `worktreeMissingReason`: `dir` = directory gone, `source` = the worktree list (git or Orca) no longer has it). The code it runs may be gone. devhub only reports this when the worktree list is fresh, so a temporary Orca failure does not raise it. Ask the user which worktree to move it to (usually the main checkout), then `devhub restart <service> --worktree <path>`; or `devhub stop <service>`. The audit log records the switch with `reason: worktreeMissing` and the old path.

## Claims

`devhub claims` lists holders, expiry and reasons (default 30 minutes, max 4 hours; `--ttl 2h`). Every claim you make (`claim`, `restart --here`, `start --here`) requires `--reason "<one sentence>"` (rejected without it): what you are doing and which PR or branch, at most 200 characters, no secrets. A blocked session sees it, so mention what lets them judge how long you need. Extend your own with `devhub claim renew` (add `--reason` to change it). Free yours with `devhub release --here`. Another session's claim: wait with `--wait-claim`, otherwise report. `--override` is only for when the user says so.

## Audit

`devhub audit [--actor ui|agent|mcp|agent:<name>] [--since <ISO time>] [--limit N]` shows who did what, including scheduled restarts.
