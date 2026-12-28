# devhub

[繁體中文](README.md)｜English｜[日本語](README.ja.md)｜[한국어](README.ko.md)

[![Release](https://img.shields.io/github/v/release/vantist/DevHub)](https://github.com/vantist/DevHub/releases/latest)
[![test](https://github.com/vantist/DevHub/actions/workflows/test.yml/badge.svg)](https://github.com/vantist/DevHub/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Local dev tooling for AI-agent-driven development: Claude Code, Codex and Antigravity start, restart and stop services and switch git worktrees directly, and you just ask.

![devhub](docs/images/en/screenshot.png)

Home page: <https://devhub.vantist.dev/en/> (Traditional Chinese: <https://devhub.vantist.dev>)

## What it solves

- After an agent changes code, it restarts the service and switches to the right worktree itself; you don't switch windows or type commands.
- Claim a service with a required reason so other agents can't switch it away until it expires, and can see what it is for and when it ends; every operation leaves an audit log.
- Workspace locks: lock the worktrees you depend on (`git worktree lock`) so cleanup does not delete them; lock and query from the UI, CLI or MCP, with warnings for paths hardcoded in service scripts.
- All services share one development domain through the built-in HTTPS reverse proxy; the web UI shows what the agent did and lets you operate things yourself.

## Installation

Requirements: Node.js 20 or later; macOS, Linux or Windows 10／11. The plugin contains the complete server, CLI and skill, no clone needed.

**One-line install** (detects the agents you have):

```sh
npx @vantist/devhub install
```

It runs the official commands below for each of `claude`, `codex` and `agy` it finds on PATH and edits no config file; `--claude`／`--codex`／`--agy` limits it to those agents, `--dry-run` only lists the commands, and `update` and `uninstall` run the update and removal commands. Or run them yourself:

<details open>
<summary>Claude Code</summary>

```sh
claude plugin marketplace add vantist/DevHub
claude plugin install devhub@devhub
```

</details>

<details>
<summary>Codex</summary>

```sh
codex plugin marketplace add vantist/DevHub
codex plugin add devhub@devhub
```

</details>

<details>
<summary>Antigravity</summary>

```sh
agy plugin install https://github.com/vantist/DevHub
```

</details>

<details>
<summary>Orca</summary>

Install into [Orca](https://github.com/stablyai/orca): see services, proxy, notifications and system status in the sidebar, start, stop and restart services right from the sidebar, hand other requests to your agent in one click, start and stop devhub from the status bar, MCP included ([details](https://devhub.vantist.dev/en/docs/agents/#orca-plugin)).

```sh
orca plugin install vantist/DevHub
```

</details>

**Or paste this to your agent:**

```text
Follow https://github.com/vantist/DevHub/blob/main/docs/en/agents.md#install-as-an-agent-plugin to install the devhub plugin for the agent I'm using, then run devhub server start and tell me the URL of the admin UI.
```

Once one is installed, the admin UI lists the other agents on your machine that do not have it yet; press "Install" ([how it works](https://devhub.vantist.dev/docs/en/agents/#install-plugins-from-the-admin-ui)).

For details see [Using devhub with agents](https://devhub.vantist.dev/docs/en/agents/#install-as-an-agent-plugin).

## Quick start

1. Start the server: `devhub server start`.
2. Open <http://127.0.0.1:4999> and add your first service following [Installation and first-time setup](https://devhub.vantist.dev/docs/en/getting-started/).
3. Back in your agent, just say:
   - "Restart the api service"
   - "Switch web to the feature/login worktree and start it"
   - "Claim the db service so other sessions can't switch it away"

By default the server can only be started manually; to start it automatically when an agent session begins see [Starting the server and autostart](https://devhub.vantist.dev/docs/en/agents/#starting-the-server-and-autostart).

## Features

| Feature | Description |
|---|---|
| Service matrix and stacks | One-click start and stop, parallel startup along the dependency graph, a worktree per service, Podman／Docker containers ([Using the UI](https://devhub.vantist.dev/docs/en/usage/#service-matrix), [containers](https://devhub.vantist.dev/docs/en/containers/)) |
| Worktrees at a glance | The full branch name sits under each project name; click it to see only that project's worktrees, with uncommitted changes, agent claims and the last commit time ([details](https://devhub.vantist.dev/docs/en/usage/#worktree)) |
| Dependencies and health checks | `dependsOn` sets the startup order and `healthcheck` keeps showing healthy／unhealthy ([details](https://devhub.vantist.dev/docs/en/configuration/#dependencies-and-health-checks)) |
| Reproducible runtime environment | `envFile`, tool version checks and an environment snapshot, with sensitive values masked ([details](https://devhub.vantist.dev/docs/en/configuration/#reproducible-runtime-environment)) |
| HTTPS reverse proxy | Path prefixes or subdomains on one development domain, Let's Encrypt issued and renewed automatically, or a local CA ([details](https://devhub.vantist.dev/docs/en/https-proxy/#recommended-order)) |
| Multiple domains and ports | `proxy.domains` gives unrelated domains their own certificates and isolation, a service's `listen` opens an extra HTTPS port, and `upstreamHost` reaches backends bound only to `[::1]`, so production-style FQDN and port routing runs locally ([details](https://devhub.vantist.dev/docs/en/https-proxy/#extra-domains)) |
| New worktree initialization | The first start copies git-ignored config files and links or installs `node_modules` ([details](https://devhub.vantist.dev/docs/en/configuration/#worktree-initialization)) |
| Scheduled restart | `restartAt` restarts a service every day, handy for a dev server whose license expires daily ([details](https://devhub.vantist.dev/docs/en/configuration/#scheduled-restart)) |
| Restore on start | Optional (off by default): when devhub starts, it starts services that were not stopped but whose process is gone (after a reboot or a kill), in the same worktrees, bringing up the container engine if needed ([details](https://devhub.vantist.dev/docs/en/usage/#restoring-services-when-devhub-starts)) |
| Browser notifications | System notifications for unexpected stops, build failures, health changes and new versions ([details](https://devhub.vantist.dev/docs/en/usage/#browser-notifications)) |
| CLI and plugin for agents | CLI, MCP, skill, audit log, env values masked by default, an optional admin API token ([details](https://devhub.vantist.dev/docs/en/agents/)) |
| AI suggestions (off by default) | Open the chat panel from the ✦ in the corner or next to a service and ask follow-ups; Claude Code, Codex or Antigravity on your machine proposes changes (it can only read devhub state through read-only tools), shown as a diff and written only when you press "Apply". Needs your consent to turn on ([details](https://devhub.vantist.dev/docs/en/usage/#ai-suggestions)) |
| Four-language UI | 繁體中文, English, 日本語, 한국어, switched live from the header ([details](https://devhub.vantist.dev/docs/en/usage/#header)) |
| Light／dark appearance | System, Light or Dark; the default follows the OS, switched live from the header and remembered per browser ([details](https://devhub.vantist.dev/docs/en/usage/#header)) |

<details>
<summary>Forward-only route editor</summary>

Forward-only routes can share an upstream across domains. Other services can reference their URLs in `env`. [Forward-only route editor](https://devhub.vantist.dev/docs/en/https-proxy/#forward-only-routes)

![Forward-only route editor](site/img/en/forward-route-editor.png)

</details>

![Worktree switcher](docs/images/en/worktree-switcher.png)

![Service health state](docs/images/en/health-status.png)

![Proxy certificates and listeners](docs/images/en/proxy-status.png)

![worktree initialization page](docs/images/en/worktree-init-panel.png)

![AI suggestions chat panel](docs/images/en/ai-suggest.png)

![Restore notification on start](docs/images/en/restore-after-reboot.png)

## Updating

In Claude Code run `/devhub:update` to turn on auto-update; for other agents and the manual update commands see [Automatic updates](https://devhub.vantist.dev/docs/en/agents/#automatic-updates). Only core changes need `devhub server restart`; the update notice says so and managed services are unaffected, see [Does an update need a restart?](https://devhub.vantist.dev/docs/en/agents/#does-an-update-need-a-restart). If you installed from the old source (a private GitLab, 0.6.x and earlier), see [Migrating from the old source](https://devhub.vantist.dev/docs/en/agents/#migrating-from-the-old-source).

## Documentation

The admin UI is available in Traditional Chinese, English, Japanese and Korean; these docs use the English button names.

| Document | When to read it |
|---|---|
| [Installation and first-time setup](https://devhub.vantist.dev/docs/en/getting-started/) | First install, finding the config file location, the repo list and worktree sources |
| [Configuration reference](https://devhub.vantist.dev/docs/en/configuration/) | Looking up `services.json` fields, prestart, stacks, dependencies and health checks, the readiness model, envFile and tool version requirements, container kinds, environment variables |
| [Using the UI](https://devhub.vantist.dev/docs/en/usage/) | Learning the service matrix, stacks, worktree switching, logs, the editor and the activity log |
| [HTTPS reverse proxy](https://devhub.vantist.dev/docs/en/https-proxy/) | Letting services share a development domain with HTTPS: Let's Encrypt (Cloudflare／DuckDNS), local self-signed CA, your own certificate, advanced routing (subdomains, other domains, extra ports, headers, timeouts, HTTP/2), the Settings panel, corporate proxy |
| [Podman / Docker containers](https://devhub.vantist.dev/docs/en/containers/) | Starting databases and other containers together with services, or building from a Containerfile／Dockerfile |
| [Using devhub with agents](https://devhub.vantist.dev/docs/en/agents/) | Letting Claude Code, Codex and Antigravity restart services: plugin installation, server commands and autostart, CLI commands, the MCP server, exit codes, claims, the admin API token, audit |
| [CLI and UI feature parity](https://devhub.vantist.dev/docs/en/cli-parity/) | Finding which CLI command matches a UI feature, and which are deliberately excluded |
| [Limitations](https://devhub.vantist.dev/docs/en/limitations/) | Before choosing devhub: what it doesn't do and its known limitations |
| [Windows](https://devhub.vantist.dev/docs/en/windows/) | Running on Windows, or when IIS holds 443 or stopping behaves differently |
| [Troubleshooting](https://devhub.vantist.dev/docs/en/troubleshooting/) | Looking up what to do about an error or odd behavior, by symptom |
| [Development and maintenance](https://devhub.vantist.dev/docs/en/development/) | Changing the code, running tests, understanding the file layout and security model, deploying the intro page |
| [Windows acceptance checklist](https://devhub.vantist.dev/docs/en/windows-acceptance/) | Verifying on real Windows and reporting the results |
| [Glossary](https://devhub.vantist.dev/docs/en/glossary/) | Fixed translations and writing rules to check before writing or translating docs |

## Development

To work on devhub itself, clone and run directly; see [Development and maintenance](https://devhub.vantist.dev/docs/en/development/):

```sh
git clone https://github.com/vantist/DevHub.git devhub
cd devhub
npm ci
node devhub.mjs
```

## License

[MIT](LICENSE)
