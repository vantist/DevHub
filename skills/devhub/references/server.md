# The devhub server

The CLI and MCP talk to a local devhub server. If it is not running (exit 4, or the session-start hint says so), ask the user before starting it. When the user enabled autostart (`devhub server status --json` shows `autoStart: true`), a session start launches it automatically; no need to ask.

```sh
devhub server start      # starts in the background from a copy in the config dir's runtime/ (--no-copy runs from this directory); returns once the management API is up; already running -> reports sourceRoot/runtimeRoot/version, no second start
devhub server status     # running, pid, sourceRoot, runtimeRoot, version, uptime; exit 4 when not running
devhub server restart    # stop, then start from THIS CLI's directory (picks up a plugin update)
devhub server stop       # stops devhub only; managed services keep running
devhub server autostart [on|off]   # start on session start (default off); change only when the user asks
devhub server restore [on|off]     # restore services whose process is gone, on server start (default off); change only when the user asks
```

## Restore on start

With `restore on`, every server start (after a reboot, an OOM kill of devhub and its services, or a devhub restart after only some services died) starts the services that someone did not stop but whose process is gone, in `dependsOn` order, each in the worktree it ran in. Services someone stopped stay stopped; running ones are left alone, so restarting only the devhub server restores nothing. A stopped container engine is started first; if that fails the container is reported failed with the reason. devhub does not start at OS boot by itself and does not come back after being killed: restore happens when something starts the server (`server start`, or autostart at an agent session). `devhub server restore` (no argument) shows the setting and the last start's results; tell the user about failures instead of retrying blindly. The config key is still `server.restoreOnBoot`.

## No `node`, `devhub` or `claude` on PATH

A machine with only the Claude desktop app has none of them on PATH. Restart through the MCP tool `devhub_server {action: "restart", confirm: true}`, or run the CLI with absolute paths: `"<node executable>" "<plugin dir>/bin/devhub.mjs" server restart` (the session-start hint prints this exact form). The server itself always relaunches with its own node (`process.execPath`), so the admin UI's restart button works the same way. If the restart fails the UI shows the reason (from `server.log`); do not retry in a loop, report it to the user.

## `server start` result

JSON fields: `already`, `pid`, `root`, `version`, `notes` (why proxy binding of 443/80 failed; the management API still works), `relation`, `hint`. `relation` and `hint` describe the version of this CLI against the running server: `same` is informational (different source directory), `older` is a warning; neither means restart.

First start without `node_modules` runs `npm ci --omit=dev` (needs network, takes longer; uses the npm shipped next to node when `npm` is not on PATH, and fails with a clear message when neither exists). On failure the message gives the reason; the log is `server.log` in the config directory.

## `server status`

`relation` is `newer`, `same`, `older` or `unknown`. Suggest `server restart` only when `updateAvailable` is `true`. Updates that only touch the UI, CLI, MCP, hook or skill apply without a restart. `coreVersion` and `apiVersion` are the server's core and protocol versions.

## Restart rules

- Run `server restart` only when the user asks, or when `updateAvailable` is `true` and the user agrees. It interrupts the admin UI and proxy for a few seconds (managed services are unaffected).
- A CLI older than the running server (`relation: older`) is refused. Add `--force-older` only if the user explicitly wants a downgrade.
- While the server is stopped or restarting, other tools fail with exit 4.
- `server stop` only stops the instance started by `devhub server`.
- Exit 6: port 4999 is held by a non-devhub process; report the pid, leave the process alone. Exit 7: cannot tell; retry once later.
