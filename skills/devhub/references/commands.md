# Command reference

`devhub <command> --help` shows per-command help. CLI and MCP parity: [docs/cli-parity.md](../../../docs/cli-parity.md). Details for agents: [docs/agents.md](../../../docs/agents.md).

`--json` prints one JSON object on success and failure; a failure is `{"ok":false,"error":...}`. Always pass it when you parse output.

## Commands by category

| category | commands |
|---|---|
| service operations | `devhub start\|stop\|restart <service...> [--here\|--worktree <path>] [--rebuild] [--takeover] [--no-wait]`; `devhub stop <service> --force` (force-end a service stuck in "stopping"); `devhub rebuild <service> [--restart]` |
| projects and stacks | `devhub repo list\|add [path] [--name <name>]\|remove <name>` (repo list, see [repos.md](repos.md)); `devhub project list\|start\|restart\|stop <project\|repo>`; `devhub stack list\|show\|create\|update\|rename\|delete\|start\|stop\|restart <name>`; on conflict pass `--switch` or `--keep-existing` |
| service config | `devhub service list\|show\|add\|update\|delete\|select\|suggest\|restart-at\|containers\|import-container` (`suggest`: [onboarding.md](onboarding.md); see [services-and-stacks.md](services-and-stacks.md)) |
| worktree init | `devhub worktree-init suggest\|set\|show\|apply` (see [worktree-init.md](worktree-init.md)) |
| observe | `devhub status` (per service `port`, `url` to open in the browser, `worktreeBranch`, `ready`), `devhub logs <service> [--tail N] [--follow]`, `devhub worktrees [--refresh]`, `devhub audit`, `devhub env <service>` (snapshot of cwd, environment variables, tool versions; secrets masked) |
| claims | `devhub claim --reason "<why>"` (also required by `start`/`restart --here`), `devhub claim renew`, `devhub release`, `devhub claims` |
| workspace locks | `devhub lock <path> --reason "<why>"`, `devhub unlock <path> [--override]`, `devhub locks` |
| proxy and certificates | `devhub proxy status\|rebind\|renew\|logs`, `devhub tls show\|test\|apply`, `devhub ca path\|trust` (see [proxy-and-certs.md](proxy-and-certs.md)) |
| container engine | `devhub machine status\|start\|stop` |
| devhub itself | `devhub agents-hint [--here]` (note for the project's AGENTS.md; see [onboarding.md](onboarding.md)), `devhub server ...` (see [server.md](server.md)), `devhub config path\|export`, `devhub mcp` (stdio MCP server, registered by the plugin; see [mcp.md](mcp.md)), `devhub plugin check\|list\|autoupdate [on\|off]`, `devhub plugin update <claude\|codex\|antigravity\|clone ...>\|--all --yes` (needs the owner's consent; see SKILL.md), `devhub ai status\|enable\|disable\|revoke\|ask` (off by default; see [ai.md](ai.md)) |

`devhub logs --follow` streams forever; use `--tail` and poll instead. The MCP `devhub_observe` logs action has no follow either (poll with `since`).

## Naming a service

`<service>` accepts, case-insensitively for paths and names:

- key: `demoapi`
- port: `5411` or `:5411` (digits alone always mean a port; works for container services too)
- proxy path: `/demoapi`
- display name: `"Demo API"`

Combine with `--here`: `devhub restart 3000 --here --reason "…"`. Not found or ambiguous gives exit 1 with candidates; retry with the key. A port that belongs to no configured service is only reported; leave the process holding it alone.

## Behaviors worth knowing

- A service held by an external process (`external: true`) needs `--takeover` to stop or take over, which kills that process: ask the user first. System processes can never be touched.
- Container services (`kind` is `container` or `compose`) have no pid or worktree; `--here` does not apply, name them explicitly.
- If the admin API has a token (`devhub server token on`), the CLI and MCP read the token file themselves. Never print or paraphrase its contents.

## Identity

Calls are recorded as `agent:<name>` (`--actor` or `DEVHUB_ACTOR`, default `agent`) in the UI and audit log. The claim session derives from actor and worktree, so repeated calls from one worktree share one session.
