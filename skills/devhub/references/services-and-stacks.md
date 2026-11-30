# Services, stacks and containers

## Edit service config

- `devhub service show <service> --json` shows status and full config. `env`, `environment` and `build.args` values print as `***`.
- `devhub service update <service> --set key=value` merges into the current config (`a.b` reaches nested fields; a value that parses as JSON is JSON; `env.*` is always text).
- Whole-config replacement: pass JSON by `--file <path>` or stdin, then `--set` applies on top. Start from `devhub service show <key> --reveal --json` (field `conf`).
- Never save content containing `***` back (the save is rejected), and never paste `--reveal` output to the user or into documents.
- Changes apply at the next start. `service delete` needs the user's consent and is refused while the service is running or referenced by a stack.
- Select a worktree without starting: `devhub service select <service> --here`.

## Stacks and projects

- A stack is an ordered set of services (`--members` lists service keys or `@other-stack`; array order is start order). Create from what is running with `devhub stack create <name> --from-running`.
- A project is every service of one repo: `devhub project start|restart|stop <project|repo>`.
- If a stack already runs from another worktree, start/restart exits 3. `--switch` or `--force-switch` replaces that worktree and can interrupt other work: ask the user first. `--keep-existing` keeps the current worktree and switches nothing.
- Services with `dependsOn` start in dependency order within a stack or project. Starting one service alone whose dependency is not ready exits 1 and names the dependency to start first.

## Scheduled restart

Restarts running services every day at fixed times (for example dev servers whose license expires daily). Times are `HH:MM`, server local time, several at once.

```sh
devhub service restart-at <service> add 04:00 13:30
devhub service restart-at <service> remove 13:30
devhub service restart-at <service> set 04:00 16:00
devhub service restart-at <service> clear
devhub service restart-at <service> list      # omitting the operation also lists
```

MCP: `devhub_service {"action":"restart-at","service":"api","op":"add","times":["04:00","13:30"]}`.

Effective immediately, no service restart needed. Only running services restart; a claimed service is skipped; missed times are not replayed. Results appear in `devhub audit` as `schedule.restart` and `schedule.skip`.

## Containers

- `devhub service containers` lists containers on the engine; `devhub service import-container <name> [--key K]` turns one into a service.
- Container services use `readyCmd` for readiness. `devhub rebuild <service>` rebuilds the image.
- Engine is down: `devhub machine status`, then `devhub machine start`. `machine stop` needs the user's consent.
