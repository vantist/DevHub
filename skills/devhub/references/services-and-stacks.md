# Services, stacks and containers

## Edit service config

- `devhub service show <service> --json` shows status, raw config and any expanded service URL references. Secret values are masked.
- `devhub service update <service> --set key=value` merges into the current config (`a.b` reaches nested fields; a value that parses as JSON is JSON; `env.*` is always text).
- Remove fields with `service update <service> --unset path --unset env.PORT` (MCP `unset: ["path", "env.PORT"]`). A process service without `path` stays visible.
- Whole-config replacement: pass JSON by `--file <path>` or stdin, then `--set` applies on top. Start from `devhub service show <key> --reveal --json` (field `conf`).
- Never save content containing `***` back (the save is rejected), and never paste `--reveal` output to the user or into documents.
- Changes apply at the next start. `service delete` needs the user's consent and is refused while the service is running or referenced by a stack.
- Select a worktree without starting: `devhub service select <service> --here`.

## Host name, extra port and upstream address

Optional routing fields; leave them out unless the user needs one of these cases. Details and the proxy side (`proxy.domains`, certificates) are in [proxy-and-certs.md](proxy-and-certs.md).

- Route by FQDN: `host` set to a domain listed in `proxy.domains`.
  `{ "host": "share.example.dev", "path": "/", "port": 8443 }`
- Same domain, route by port: `listen` (1024–65535, not a devhub port). The service is then served only on that port.
  `{ "path": "/", "port": 5100, "listen": 8444 }`
- Backend bound to `[::1]` only: `upstreamHost: "::1"` (allowed: `127.0.0.1`, `::1`, `localhost`). `service suggest` fills this in when `launchSettings.json` uses `[::1]`.
  `{ "path": "/api", "port": 5100, "upstreamHost": "::1" }`
- App picks its mode from the port in `Host`: same `listen` and `port`, which requires `upstreamHost: "::1"`.
  `{ "path": "/", "port": 8444, "listen": 8444, "upstreamHost": "::1" }`

```sh
devhub service update artifactShell --set listen=8444 --set upstreamHost=::1
```

## Forward-only routes and URL references

Add a service with JSON such as `{"key":"share","kind":"route","host":"share.example.dev","path":"/","port":443,"upstreamHost":"::1"}`. Declare extra domains in `proxy.domains` first. Route services have no lifecycle controls and can share one upstream port. When sharing the main HTTPS port, the upstream must bind to `[::1]` and the domain must resolve locally to IPv4. The proxy forwards HTTP and preserves Host by default.

Save any target route before referencing its URL. Set a process service's `env` to values like `${service:share.origin}/login` or `${service:share.url}`. Use `.origin` for scheme and host (no trailing slash), `.url` to include the route path, or `.host` for host and optional port. Other dollar expressions stay literal. Restart the consuming service to pick up changes. ASP.NET Core reads nested keys like `Section__Key` or `Section__0__Key`. With Node, leave defaults in `.env` and put the references in devhub's `env`, which overrides `envFile`.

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
