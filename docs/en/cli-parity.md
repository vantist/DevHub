[← Back to README](../../README.en.md)｜[Docs index](README.md)｜[繁體中文](../cli-parity.md)

# CLI and UI feature parity

Every feature of the UI and the management API can be driven from the `devhub` CLI, so agents can manage devhub themselves. This table is the single source of truth: `test/cli-parity.test.mjs` parses the API routes in `devhub.mjs`, and every route must appear here with the status "Aligned" (the CLI command must really exist and the CLI source must really call that route) or "Excluded: reason". If you add an API without updating this table and the CLI, the test fails.

For command usage see [Using devhub with agents](agents.md) or `devhub <command> --help`.

| Feature | Where in the UI | API | CLI command | Status |
|---|---|---|---|---|
| Start a service | "Start" on the service row | `POST /api/services/:key/start` | `devhub start <service>` | Aligned |
| Restart a service | "Restart" on the service row | `POST /api/services/:key/restart` | `devhub restart <service>` | Aligned |
| Stop a service | "Stop" on the service row | `POST /api/services/:key/stop` | `devhub stop <service>` | Aligned |
| Force stop | "Force" on a stopping service row | `POST /api/services/:key/forcestop` | `devhub stop <service> --force` | Aligned |
| Take over an occupied port | "Take over" on the service row | `POST /api/services/:key/takeover` | `devhub start <service> --takeover` | Aligned |
| Rebuild (prestart; for containers, rebuild the image) | "Rebuild" on the service row | `POST /api/services/:key/rebuild` | `devhub rebuild <service>` | Aligned |
| Choose a worktree (without start／stop) | worktree dropdown on service and project rows | `POST /api/services/:key/select` | `devhub service select <service> --worktree <path>` | Aligned |
| View a service's full config | Service editor | `GET /api/state` | `devhub service show <service>` | Aligned |
| Environment snapshot (cwd, environment variables, envFile, tool versions, readiness probe) | "Environment snapshot" in the service editor | `GET /api/services/:key/env` | `devhub env <service>` | Aligned |
| Add a service | "Add" in the service editor | `POST /api/services` | `devhub service add` | Aligned |
| Edit a service | "Save" in the service editor | `PUT /api/services/:key` | `devhub service update <service>` | Aligned |
| Delete a service | "Delete" in the service editor | `DELETE /api/services/:key` | `devhub service delete <service> --yes` | Aligned |
| List containers on the engine | "Import from an existing container" in the editor | `GET /api/containers` | `devhub service containers` | Aligned |
| Import an existing container as a service | "Import from an existing container" in the editor | `GET /api/containers`<br>`POST /api/services` | `devhub service import-container <container name>` | Aligned |
| Project row: start／restart all | "Start all" and "Restart all" on the project row | `POST /api/groups/:name/start` | `devhub project start <project>`<br>`devhub project restart <project>` | Aligned |
| Project row: stop all | "Stop all" on the project row | `POST /api/groups/:name/stop` | `devhub project stop <project>` | Aligned |
| Keep existing or switch on conflict | Conflict panel on project rows and stack cards | `POST /api/groups/:name/start`<br>`POST /api/stacks/:name/start` | `devhub project start <project> --keep-existing`<br>`devhub stack start <name> --switch` | Aligned |
| Stack list and state | Stack cards | `GET /api/state` | `devhub stack list`<br>`devhub stack show <name>` | Aligned |
| Stack: start／restart | "Start" and "Restart" on the stack card | `POST /api/stacks/:name/start` | `devhub stack start <name>`<br>`devhub stack restart <name>` | Aligned |
| Stack: stop | "Stop" on the stack card | `POST /api/stacks/:name/stop` | `devhub stack stop <name>` | Aligned |
| Create a stack (specifying members) | Stack editor | `POST /api/stacks` | `devhub stack create <name> --members a,b` | Aligned |
| Create a stack from running services | "Save as stack" in the stack bar | `POST /api/stacks` | `devhub stack create <name> --from-running` | Aligned |
| Change stack members and order | Stack editor | `PUT /api/stacks/:name` | `devhub stack update <name> --members a,b` | Aligned |
| Rename a stack | Stack editor | `PUT /api/stacks/:name` | `devhub stack rename <old name> <new name>` | Aligned |
| Delete a stack | "Delete" on the stack card | `DELETE /api/stacks/:name` | `devhub stack delete <name> --yes` | Aligned |
| Service state overview | Service matrix | `GET /api/state` | `devhub status` | Aligned |
| worktree list and immediate refresh | "Refresh" in the header | `GET /api/state` | `devhub worktrees --refresh` | Aligned |
| Service log (tail) | "Log" on the service row | `GET /api/logs/:key/text` | `devhub logs <service> --tail N` | Aligned |
| Service log (follow) | Log drawer | `GET /api/logs/:key` | `devhub logs <service> --follow` | Aligned |
| Clear the log view | "Clear" in the log drawer | — | — | UI only: it just clears the text on screen and leaves the log file alone, so the CLI has no counterpart |
| Proxy log | Header Proxy → "Log" | `GET /api/proxy/logs/text`<br>`GET /api/proxy/logs` | `devhub proxy logs`<br>`devhub proxy logs --follow` | Aligned |
| Query and filter the audit log | Header "Activity log" | `GET /api/audit` | `devhub audit` | Aligned |
| Claim a service | (only agents can claim) | `POST /api/claims` | `devhub claim <service>` | Aligned |
| Extend a claim | (agents only) | `POST /api/claims/:key/renew` | `devhub claim renew <service>` | Aligned |
| Release your own claim | 🔒 on the service row | `POST /api/claims/:key/release` | `devhub release <service>` | Aligned |
| List claims | 🔒 on the service row | `GET /api/claims` | `devhub claims` | Aligned |
| Manually release someone else's claim | "Release" on the 🔒 of a service row | `POST /api/claims/:key/release` | `devhub release <service> --override --yes` | Aligned |
| Continue after overriding a claim | Confirmation dialog when claimed | — (the `overrideClaim` flag of start／restart／stop) | — | Excluded: `overrideClaim` is available only to the UI (actor ui); agents are always refused, which is a deliberate security rule locked in by a test. To act on a service someone else has claimed, an agent uses `release --override --yes` to release it first and then operates, leaving an audit record |
| Proxy state | Header Proxy pill | `GET /api/state` | `devhub proxy status` | Aligned |
| Rebind 443／80 | Proxy → "Rebind" | `POST /api/proxy/rebind` | `devhub proxy rebind` | Aligned |
| Certificate renewal | Certificate → "Renew" | `POST /api/proxy/renew` | `devhub proxy renew --yes` | Aligned |
| View proxy and certificate settings | Settings panel | `GET /api/tls` | `devhub tls show` | Aligned |
| Test the connection | "Test connection" in the Settings panel | `POST /api/tls/test` | `devhub tls test` | Aligned |
| Apply settings, write or clear the token | "Apply" and "Clear token" in the Settings panel | `POST /api/tls/apply` | `devhub tls apply --yes` | Aligned |
| View the local root CA path and trust instructions | Settings panel (when the certificate mode is local CA) | `GET /api/ca` | `devhub ca path`, `devhub ca trust` | Aligned |
| Podman machine state | Header Machine pill | `GET /api/state` | `devhub machine status` | Aligned |
| Start the Podman machine | Machine → "Start" | `POST /api/machine/start` | `devhub machine start` | Aligned |
| Stop the Podman machine | Machine → "Stop" | `POST /api/machine/stop` | `devhub machine stop --yes` | Aligned |
| devhub server information | (none; lets the CLI identify the instance) | `GET /api/server` | `devhub server status` | Aligned |
| New-version check state and immediate check | Header "New version" pill and "More → Check for updates" | `GET /api/update`, `POST /api/update/check` | `devhub plugin check` | Excluded: the CLI calls the same `refreshCheck` directly (sharing the cache file) and doesn't need the server running; the API is only for the page to read the background check result |
| Admin entry switch on the proxy domain | "Allow opening the admin UI through the proxy domain (/devhub/)" in the Settings panel | `POST /api/server/settings` | `devhub server proxy-admin on` | Excluded: the CLI writes the config's `server.adminViaProxy` directly (the same field as the UI), so it works even when the server isn't running and doesn't go through this API |
| Autostart switch | "Autostart devhub" in the Settings panel | `POST /api/server/autostart` | `devhub server autostart on` | Excluded: the CLI writes the config's `server.autoStart` directly (the same field as the UI), so it works even when the server isn't running and doesn't go through this API |
| Start, stop and restart the devhub server | (none; the UI itself depends on the server) | — | `devhub server start`<br>`devhub server stop`<br>`devhub server restart` | CLI only: bypasses the management API and works even when the server isn't running |
| Config file path | The config file notice at the top of the page | `GET /api/state` | `devhub config path` | Aligned |
| Export the current config (without secrets) | (none) | `GET /api/config` | `devhub config export` | Aligned |
| Expand／collapse project rows, popovers, drag-to-reorder in the editor, light／dark theme | The whole page | — | — | UI only: purely visual actions with no server state; use `stack update --members` for stack member order |

## Exclusions and deliberate differences

- **Clear the log view** and **Continue after overriding a claim**: see the reasons in the table above.
- A token can only be written from stdin or a file (`--token-stdin`, `--token-file`); it is never accepted as a command-line argument and is never printed. The UI can take a token as input, but the CLI can't take one as an argument, so that it stays out of shell history and process lists.
- Operations that need `--yes`: deleting services and stacks, certificate renewal, applying TLS settings, stopping the Podman machine, and overriding someone else's claim. In non-interactive mode they are always refused without `--yes` (exit 8); an interactive terminal asks.
