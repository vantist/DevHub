# devhub

[繁體中文](README.md)｜English｜[日本語](README.ja.md)｜[한국어](README.ko.md)

Local dev tooling for AI-agent-driven development: Claude Code, Codex and Antigravity start, restart and stop services, switch git worktrees and claim services (so other agents can't switch them away) directly through MCP, CLI or a skill, and you just ask. All services share a single development domain through the built-in HTTPS reverse proxy, and the web UI shows you what the agent did and lets you operate things yourself.

![devhub](docs/images/en/screenshot.png)

Home page: <https://devhub.vantist.dev/en/> (Traditional Chinese: <https://devhub.vantist.dev>)

- Service matrix and stacks: one-click start and stop, parallel startup along the dependency graph, a worktree chosen per service, and Podman／Docker container support (containers can be built from a Containerfile／Dockerfile).
- Service dependencies and health checks: `dependsOn` (`service_started`／`service_healthy`) decides startup order, and `healthcheck` (http／tcp／exec; usable for containers too) keeps showing healthy／unhealthy, with processes and containers sharing one readiness model.
- Reproducible runtime environment: `envFile` reads `.env`, and `requires` checks tool versions before startup (it also reads `.nvmrc`, `global.json`, `mise.toml` and so on, and never installs anything); `devhub env <service>` and the UI's "Environment snapshot" show the service's actual cwd, environment variables (sensitive values masked) and tool versions.
- The admin UI is available in 繁體中文, English, 日本語 and 한국어: the language menu in the header switches instantly, the default follows the browser language, and the choice is kept in the browser. See [Using the admin UI](docs/en/usage.md#header).
- Built-in reverse proxy with HTTPS: services are told apart by path prefix or subdomain, with HTTP/2 on the browser side, configurable headers, path rewriting and timeouts, and an explanation page when the backend isn't running; the recommended certificates are Let's Encrypt (DNS-01, issued and renewed automatically): DuckDNS if you have no domain, Cloudflare if you have one, with no sudo on macOS or Windows (you enter the DNS provider token yourself in the management UI's "Settings"; an agent never asks for or handles it; the env file path can be picked in a dialog and shown in the file manager); when you're offline or your company network blocks outbound access, use a local CA that devhub generates itself (you trust its root CA once), or bring your own certificate files. Without `proxy.host` the proxy is off and everything else works as usual. For a comparison see [HTTPS reverse proxy](docs/en/https-proxy.md#recommended-order).
- Automatic initialization of new worktrees: the first time a service starts in a new worktree, devhub copies git-ignored config files from the main checkout and links or installs `node_modules`, and an optional `run` can execute commands for local-only setup that can't be copied (for example a tracked file whose edits are hidden with `skip-worktree`); the "worktree initialization" page in the header shows and edits each project's settings (copy list, dependency strategy) and which services override them; the service editor can also set a single service. "Fill in suggestions" works from each service's `cwd` and `envFile` (paths only, never contents); settings that belong to a single service go to the service level, and the project level only holds what several services share.

  ![worktree initialization page](docs/images/en/worktree-init-panel.png)
- Scheduled restart: set `restartAt` on a service (for example `["04:00", "13:30"]`, server local time) and it is restarted automatically every day, handy for a development server whose license expires daily. Only running services are restarted, a service claimed by an agent is skipped, and missed times are not made up; results go to the activity log and the service log, the service row shows the next restart, and the UI, the CLI (`devhub service restart-at`) and MCP can all set it.

  ![A service row showing the next restart](docs/images/en/restart-at-row.png)
- Browser notifications: while the tab is in the background, you get system notifications for unexpected service stops, start／build failures, health state changes, a stack becoming fully ready, a new version and more (turn them on from the "More" menu, pick individual items, no added dependency).
- CLI and plugin for agents: Claude Code, Codex and Antigravity can restart services themselves (through the CLI or MCP), and operations leave an audit log; env values of service configs are masked from agents by default (`--reveal` shows the originals). The management API can optionally use a token (`devhub server token on`), and the `/devhub/` entry on the proxy domain can be turned off (`devhub server proxy-admin off`); both are off by default.

## Quick start

Requirements: Node.js 20 or later; macOS, Linux or Windows 10／11.

**Recommended: use it through an agent, install the plugin, no clone.** The plugin contains the complete server, CLI and skill.

1. Install:

   ```sh
   # Claude Code
   claude plugin marketplace add vantist/DevHub
   claude plugin install devhub@devhub

   # Codex
   codex plugin marketplace add vantist/DevHub
   codex plugin add devhub@devhub
   ```

   Antigravity: `agy plugin install https://github.com/vantist/DevHub`. For details see [Using devhub with agents](docs/en/agents.md#install-as-an-agent-plugin). If you installed from the old source (a private GitLab), see [Migrating from the old source](#migrating-from-the-old-source).

   To update, see [Updating](#updating).

2. Start the server:

   ```sh
   devhub server start
   ```

   Open <http://127.0.0.1:4999>. The first start creates the config file; then add your services following [Installation and first-time setup](docs/en/getting-started.md). By default it can only be started manually; to start it automatically when an agent session begins see [agents.md](docs/en/agents.md#starting-the-server-and-autostart).

**Alternative (working on devhub itself): clone and run directly.**

```sh
git clone https://github.com/vantist/DevHub.git devhub
cd devhub
npm ci
node devhub.mjs
```

## Updating

```sh
# Claude Code: applies after a restart (or run /devhub:update inside Claude Code)
claude plugin marketplace update devhub && claude plugin update devhub@devhub

# Codex: also upgrades automatically at startup
codex plugin marketplace upgrade devhub && codex plugin add devhub@devhub

# Antigravity: install again
agy plugin install https://github.com/vantist/DevHub

# git clone
git pull

# If devhub is already running, switch to the new version
devhub server restart   # only needed when the core changed (the update notice says so); managed services are unaffected
```

- **Auto-update**: off by default in Claude Code; run `/devhub:update` or `devhub plugin autoupdate on` to turn it on. It goes by the plugin version number, so nothing updates unless the version was bumped; a failed background update gives no notice.
- **Restart-free updates**: updates to the UI, CLI, MCP, hooks and skill don't need the devhub server restarted; the server swaps the UI in live and a page reload is enough; only core changes need `devhub server restart`, and a restart doesn't stop managed processes or containers. The notice says "no restart needed" or "the devhub server needs a restart (your services are not affected)", and when an update includes a config format upgrade it says the config is converted automatically (backed up first).
- **New-version check**: the SessionStart hook and a "New version x.y.z" pill in the admin UI header notify you, notify only and never update; the network is touched at most once an hour. Run `devhub plugin check` to check manually, and set `DEVHUB_NO_UPDATE_CHECK=1` to turn it off.

The popover of the "Restart server" pill also has a "Restart devhub server now" button: after an in-page confirmation only the devhub server restarts (managed services are unaffected), and the page reloads by itself once the new server is ready.

The running version (`v0.12.1`) is always shown next to the devhub title; its popover shows the installed version, the core version and links to that version's Release page and changelog. The popovers of the "New version" and "Restart server" pills list what changed in every version between the running one and the new one (from the CHANGELOG; the newest is expanded, with a full-notes expander, and long content scrolls inside the block) plus a link to the full changelog; `devhub plugin check` prints a summary as well.

![New version pill with what's new](docs/images/en/update-pill.png)

![Version tag in the header](docs/images/en/version-tag.png)

For details see [Automatic updates](docs/en/agents.md#automatic-updates) and [Does an update need a restart?](docs/en/agents.md#does-an-update-need-a-restart).

### Migrating from the old source

Up to 0.6.x the plugin was installed from a private GitLab, which no longer receives updates (the 0.6.x version check can't reach the new releases and shows no notice). If you installed from there, switch to GitHub; your config, services and audit log (all under `~/.config/devhub`) are not affected:

```sh
# Claude Code: applies after a restart
claude plugin marketplace remove devhub
claude plugin marketplace add vantist/DevHub
claude plugin install devhub@devhub

# Codex
codex plugin marketplace remove devhub
codex plugin marketplace add vantist/DevHub
codex plugin add devhub@devhub

# Antigravity: just install again
agy plugin install https://github.com/vantist/DevHub
```

From 0.7.0 on, `devhub plugin check` and the SessionStart hook show these commands when the marketplace is registered with a source other than `vantist/DevHub`.

## Documentation

The admin UI is available in Traditional Chinese, English, Japanese and Korean; these docs use the English button names.

| Document | When to read it |
|---|---|
| [Installation and first-time setup](docs/en/getting-started.md) | First install, finding the config file location, getting worktrees without Orca |
| [Configuration reference](docs/en/configuration.md) | Looking up `services.json` fields, prestart, stacks, dependencies and health checks, the readiness model, envFile and tool version requirements, container kinds, environment variables |
| [Using the UI](docs/en/usage.md) | Learning the service matrix, stacks, worktree switching, logs, the editor and the activity log |
| [HTTPS reverse proxy](docs/en/https-proxy.md) | Letting services share a development domain with HTTPS: Let's Encrypt (Cloudflare／DuckDNS), local self-signed CA, your own certificate, advanced routing (subdomains, headers, timeouts, HTTP/2), the Settings panel, corporate proxy |
| [Podman / Docker containers](docs/en/containers.md) | Starting databases and other containers together with services, or building from a Containerfile／Dockerfile |
| [Using devhub with agents](docs/en/agents.md) | Letting Claude Code, Codex and Antigravity restart services: plugin installation, server commands and autostart, CLI commands, the MCP server, exit codes, claims, the admin API token, audit |
| [CLI and UI feature parity](docs/en/cli-parity.md) | Finding which CLI command matches a UI feature, and which are deliberately excluded |
| [Windows](docs/en/windows.md) | Running on Windows, or when IIS holds 443 or stopping behaves differently |
| [Troubleshooting](docs/en/troubleshooting.md) | Looking up what to do about an error or odd behavior, by symptom |
| [Development and maintenance](docs/en/development.md) | Changing the code, running tests, understanding the file layout and security model, deploying the intro page |
| [Windows acceptance checklist](docs/en/windows-acceptance.md) | Verifying on real Windows and reporting the results |
| [Glossary](docs/en/glossary.md) | Fixed translations and writing rules to check before writing or translating docs |

## License

[MIT](LICENSE)
