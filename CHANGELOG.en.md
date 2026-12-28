# Changelog

Traditional Chinese ([`CHANGELOG.md`](CHANGELOG.md)) is the source of truth; this file mirrors it. Each version heading carries its release date, and every entry ends with a link to its commit.

## 0.45.0 — 2026-12-28

This release **requires restarting the devhub server** (your services are not affected, and no settings are converted).

- **Added workspace locks**: lock a worktree something depends on so it does not get cleaned up. Available in the management UI, the CLI (`devhub lock` / `unlock` / `locks`) and MCP; removing someone else's lock shows the reason first and needs an explicit override. Deleting the folder directly or removing it with a double `--force` is still not prevented. ([`04e981b`](https://github.com/vantist/DevHub/commit/04e981b))
- **Added hard-coded path warnings**: devhub suggests locking when a service’s settings or the scripts it runs point into an unlocked worktree, and reports an error when they point to a path that does not exist. ([`04e981b`](https://github.com/vantist/DevHub/commit/04e981b))

## 0.44.2 — 2026-12-26

This release **requires restarting the devhub server** (your services are not affected).

- **Fixed podman not being found on macOS**: a devhub server launched from a GUI app had an incomplete PATH, so podman installed with the official installer showed as not found and restoring containers at boot failed. ([`bd7dc6f`](https://github.com/vantist/DevHub/commit/bd7dc6f))

## 0.44.1 — 2026-12-24

This release **requires restarting the devhub server** (your services are not affected).

- **Fixed running services showing as occupied after restarting devhub on macOS**: devhub occasionally recorded the wrong process identity right after starting a service, then failed to recognize it after a restart. (#96)

## 0.44.0 — 2026-12-19

This release does **not require restarting the devhub server**; just refresh the admin UI.

- **The service table is now two lines and three columns**: the path and port follow the name (first line) and the branch sits underneath (second line), so the table has only name, state and actions, with more room for state and actions. (#90)
- **A colour bar in front of each branch name**: the same branch has the same colour in the service table, the stack cards and the worktree switcher, so you can see at a glance which services are on one branch. The bar is only a hint, the branch is still shown in full as text, and colours repeat beyond six branches. (#90)

## 0.43.1 — 2026-12-13

This release **requires restarting the devhub server** (your services are not affected).

- **A service with an unconfirmed identity can no longer lead to stopping another program**: when a service was marked "identity unconfirmed" because verification failed at devhub start, a plain stop now returns right away if its port is free instead of probing the port a second time (a program that started listening between the two probes was mistaken for the service and signalled); if the port is occupied it refuses with a 409. The mark stays until you explicitly take over or the service starts normally. (#88)
- When a stop is refused (identity unconfirmed, or a system process holds the port) or the service is busy with another operation (such as a restart), the record used to restore it after a reboot or devhub restart is no longer cleared; it is cleared only when the service really stops. (#88)

## 0.43.0 — 2026-12-13

This release does **not require restarting the devhub server**. Orca plugin users get it on update, with no new permissions to approve.

- **Start, stop and restart services and check for devhub updates right from the Orca sidebar**: these low-risk actions run when you press the button, with no agent session needed; progress and the result (with the reason on failure) appear at the top of the sidebar. Every other button (settings, claims, stacks, proxy, TLS and so on) is unchanged: it types the request into the agent input box for you to confirm. The plugin accepts only these actions and existing service names, and the audit log shows the actor `orca-panel`. The CLI and MCP are unaffected. (#86)
- New `--exact-key` for `start`/`stop`/`restart`: the service argument is treated as an exact key (no trimming, no port/path/name lookup) and fails if the key is gone. The Orca panel uses it, so a key with spaces, an all-digit key, or a reassigned port can no longer hit another service. Normal usage is unchanged. (#86)

## 0.42.0 — 2026-12-12

This release **requires restarting the devhub server** (your services are not affected).

- **Restore services whenever devhub starts, not only after a reboot**: with "Restore running services when devhub starts" on, every devhub server start brings back the services that nobody (you or an agent) stopped but whose process is gone. It covers a reboot, the system killing programs when memory runs out, and a restart after devhub itself was killed; restarting only devhub while the services are still up does nothing and shows no notification. The setting is still `server.restoreOnBoot`, and one turned on in an older version keeps working. (#85)
- Why a restore failed (including a container engine that would not start) now shows in the notification and in `devhub server restore`; a failed service stays on the list and is tried again at the next devhub start. The notification no longer lists services that were already running. (#85)

## 0.41.0 — 2026-12-11

This release **requires restarting the devhub server** (your services are not affected).

- **Approve Orca plugin permissions in the web UI**: when an install or update stops at "needs approval", the page lists the permissions Orca asks for and where the plugin comes from; press "Approve and install" (or "Approve and update") instead of pasting a command into a terminal. If the plugin changes before you approve, the permissions are listed again. The CLI and MCP still cannot approve. (#84)

## 0.40.0 — 2026-12-11

This release **requires restarting the devhub server** (your services are not affected).

- **Install agent plugins from the admin UI**: devhub detects Claude Code, Codex, Antigravity and Orca on this machine; one that is present without the devhub plugin shows as "not installed", and after you confirm, its official install commands are run. Agents you do not have are not listed. Approving Orca permissions is always left to you. (#83)
- New `devhub plugin install` command and `install` action in the `devhub_plugin` MCP tool; `plugin list` also shows what is not installed. (#83)
- When an Orca plugin update asks for new permissions, the result now says "needs approval" with the next step instead of just failing. (#83)

## 0.39.0 — 2026-12-11

This release does **not require restarting the devhub server**.

- **Three more tabs in the Orca sidebar**: Proxy shows domains, certificate expiry, listeners and routes; Activity shows a notification timeline and the audit log, and can ask your agent to look into an entry; System shows the version, autostart, restore after reboot, AI suggestions, the container engine, repos and worktree setup. Buttons still only type the request into an agent input box. (#82)
- Certificate or listener errors of the proxy now appear under "Needs attention" at the top of the sidebar. (#82)

## 0.38.0 — 2026-12-11

This release does **not require restarting the devhub server**. Orca plugin users must approve the new permissions when updating, and need Orca 1.4.276 or later.

- **Sidebar panel in Orca**: "Needs attention" lists unhealthy or failed services and new versions; the Services and Stacks tabs show status, port, URL, worktree, dependencies, claim, environment variables (masked) and log. Language and light/dark follow Orca. (#81)
- **Buttons hand requests to your agent**: start, stop, restart, switch worktree, claim, edit settings, debug and so on only type the request into an agent input box in the current workspace without sending it; a new agent is opened when there is none. (#81)
- **The Orca plugin includes MCP**: agents launched by Orca have the devhub tools right away. (#81)

## 0.37.0 — 2026-12-11

This release **requires restarting the devhub server** with `devhub server restart` after updating.

- **A new way to install: the Orca plugin**: `orca plugin install vantist/DevHub` (Orca 1.4.248 or later). The Orca status bar shows whether devhub is running; one click starts it and opens the admin UI in an Orca browser tab. Start, stop and restart are in the command palette, and the `autoStart` setting still applies. The Claude Code, Codex and Antigravity plugins are unaffected. (#80)
- **The version and update list knows about Orca**: with the Orca plugin installed it shows its version and can run `orca plugin update` for you. (#80)
- **The one-command installer supports Orca**: `npx @vantist/devhub install --orca`; without `--orca` nothing changes. (#80)

## 0.36.0 — 2026-12-11

This release **requires restarting the devhub server** with `devhub server restart` after updating. The state file is converted automatically (backed up first).

- **Restore running services after a reboot (optional, off by default)**: tick it in "Settings" or run `devhub server restore on`. The first time devhub starts after a reboot, it starts what was running, in the same worktrees and in dependency order; services you stopped stay stopped and failures are explained in a notification. devhub itself still does not start at OS boot. (#79)
- **Docker is started when it is not running**: starting a container opens Docker Desktop or OrbStack and waits up to 3 minutes (the podman machine was already started automatically). (#79)
- **Fixed the error when the container engine is unreachable**: it could report that the container did not exist; it now says the engine cannot be reached. (#79)
- **Fixed services possibly shown as running after a reboot**: process records from before the boot are discarded, so a reused process id no longer shows a wrong state or lets "Stop" end another program. (#79)

## 0.35.0 — 2026-12-09

**No devhub server restart needed** (only the CLI, MCP, SessionStart hint, skill and docs changed); reopen running agent sessions so they load the new skill and MCP text.

- **Agents think of devhub more often**: the skill's trigger words cover what an agent does on its own (`npm run dev`, `dotnet run`, `runserver`, "run the app", "test in the browser", "localhost:<port>", "port already in use／EADDRINUSE", "restart the backend", "check server logs"). The MCP server returns `instructions` in `initialize`, so environments without the SessionStart hook (Codex) still see "when to use devhub"; the first sentence of `devhub_ops` now says it replaces starting a dev server yourself. (#78)
- **A port conflict no longer ends in killing a process or picking another port**: the skill and troubleshooting say to run `devhub status` first to see which service and worktree hold the port, then `restart --here`; `--takeover` (which kills an outside process) joins the "ask the user first" list. Server output always comes from `devhub logs`, never from tailing a file. (#78)
- **`devhub status` reports the test address `url`**: the HTTPS proxy address when the service has a proxy route and the proxy is listening, so CORS and cookies behave as in real use when the agent tests with it; otherwise `http://localhost:<port>/`. The text output gains a URL column. (#78)
- **Frontend and backend are verified together with `restart --here` or a stack**, dependency order handled for you; when devhub is installed but not running, the SessionStart hint tells the agent that devhub manages the local dev servers and to ask the user whether to start it when needed, not to start devhub or its own server. (#78)
- **New `devhub agents-hint [--here]`**: read-only; prints a short note to paste into a project's `AGENTS.md`／`CLAUDE.md` (these servers are managed by devhub, how to use it); with `--here` and a running devhub it names the project's service keys. It writes no file, and an agent writes a project file only when the user agrees. (#78)

## 0.34.0 — 2026-12-09

This release **requires restarting the devhub server** with `devhub server restart` after updating.

- **Appearance menu: System, Light, Dark.** The header gets an appearance button with System (the default: it follows the operating system's light／dark setting and the page switches as soon as the system does), Light and Dark. The choice is kept in this browser and the wrong theme never flashes on reload; if you never pick one, nothing looks different from before. The notification center, dialogs, forms, scrollbars and the Log panel stay readable in both. (#77)

## 0.33.0 — 2026-12-09

This release **requires restarting the devhub server** with `devhub server restart` after updating.

- **Notification center.** The header gets a bell with an unread count; opening it shows a timeline on the right with every notification's content, target and source (CLI, MCP, API, File, UI), and lets you mark all read or clear. The history keeps up to 100 entries and lives only in this browser. (#76)
- **Toasts no longer replace each other.** Up to 3 stack in the top right and the rest collapse into "N more"; each counts down on its own, pauses while the pointer or focus is on it, and can be closed individually, and errors stay until you close them. Starts, stops, saves, errors and outside changes all go through the same queue. (#76)

## 0.32.0 — 2026-12-09

This release **requires restarting the devhub server** with `devhub server restart` after updating.

- **Service chips on stack cards can release a claim too.** A claimed chip shows "🔒 time left"; click it twice (the second time reads "Press again to release") to release it, using the same two-step confirmation and release API as the service row. The lock now follows the service name. (#75)

## 0.31.0 — 2026-12-09

This release **requires restarting the devhub server** with `devhub server restart` after updating.

- **The open UI follows outside changes.** Changes made through the CLI, MCP, direct API calls or by editing the config file update the page within about 3 seconds, including open editors and settings panels (unsaved input is kept), with no reload. (#73)
- **You can see who changed what.** A notice names the item and the source; your own actions in the UI aren't announced. (#73)

## 0.30.0 — 2026-12-08

This release **requires restarting the devhub server** with `devhub server restart` after updating; reopen agent sessions too.

- **Behavior change: claims require a reason.** `claim` and the automatic claim of `start`/`restart --here` are rejected without `--reason` (MCP `reason`); add it to your own scripts, or pass `--no-claim`. Existing claims without a reason still show. (#71)
- **Claim expiry is visible.** Service rows, the service chips on stack cards and the worktree switcher show the time left; service rows, stack cards, the worktree switcher and the override dialog show the same full details (holder, reason, expiry time, how to release). (#71)
- **Fixed the Proxy and certificate popover layout**: the URL no longer breaks mid-word and expiry dates stay on one line. (#71)

## 0.29.0 — 2026-12-07

This release **requires restarting the devhub server** with `devhub server restart` after updating.

- **Forward-only routes** let multiple domains share one upstream port and report its reachability. Process services can omit `path`; CLI and MCP updates can remove fields. (#69)
- **Cross-service URLs** can be referenced from process service `env` values and resolve again on restart. (#69)

## 0.28.2 — 2026-12-07

**Upgrade notes**: this release changes the server core, so updating the plugin **requires restarting the devhub server** (header "Server restart needed" → "Restart devhub server now", or `devhub server restart`) before it takes effect; managed services and the config file are not affected.

- **devhub no longer exits while the config file is being written**: if background repo discovery happened to read a half-written `services.json` (an editor or another program saving it), the whole devhub server exited and in-flight requests had their connections reset. It now logs the error and retries on the next worktree refresh. (#67)

## 0.28.1 — 2026-12-07

**Upgrade notes**: this release changes the server core, so updating the plugin **requires restarting the devhub server** (header "Server restart needed" → "Restart devhub server now", or `devhub server restart`) before it takes effect; managed services and the config file are not affected.

- **Trailing slash added for stripped prefixes**: for a service with `stripPrefix` or `rewritePrefix`, a browser opening the path without the trailing slash (for example `/storybook`) gets a 302 to `/storybook/` (query kept, not cached), so the page's relative assets no longer hit the domain root and return 404, and you no longer need a `proxy.rules` redirect for it. Only browser GET／HEAD page requests are affected; API calls, curl, POST and services that keep their prefix behave as before, and a matching `proxy.rules` entry takes precedence. See [HTTPS reverse proxy](docs/en/https-proxy.md). (#66)

## 0.28.0 — 2026-12-07

**Upgrade notes**: this release changes the server core, so updating the plugin **requires restarting the devhub server** (header "Server restart needed" → "Restart devhub server now", or `devhub server restart`) before the new routing fields work; configs without these fields behave exactly as before, and managed services and the config file are not affected.

- **Other domains (`proxy.domains`)**: domains besides the host name can each have their own certificate (picked by SNI) and serve only the services whose `host` is that domain, so different FQDNs don't mix; the admin UI, the `/` redirect and `proxy.rules` stay on the main domain. Let's Encrypt mode requests one certificate per domain (second confirmation, one after another, one failing doesn't affect the others), the local CA adds the domains to the SAN, and your own certificate gets the uncovered domains flagged; removing a domain keeps its certificate files. Set it with "Other domains" in the Settings panel, `devhub tls apply --set 'domains=[...]'` or MCP `devhub_tls apply`; see [HTTPS reverse proxy](docs/en/https-proxy.md). (#65)
- **Extra HTTPS ports (`listen`)**: when a service sets `listen`, devhub opens another HTTPS listener on `127.0.0.1:<listen>` and the service is served only on that port; services on the same port are split by `path`. Ports open and close as the config changes, with no restart. A port held by another program is the only one marked "Port in use"; free it and run `devhub proxy rebind`. (#65)
- **Upstream address (`upstreamHost`)**: choose `127.0.0.1` (default), `::1` or `localhost`, so backends bound only to `[::1]` are reachable for HTTP, WebSocket, health checks and the "backend not running" check; any other address is rejected. When `listen` equals `port`, `::1` is required. `devhub service suggest` fills it in when `launchSettings.json` binds `[::1]`. (#65)
- **Proxy status split into "Certificates" and "Listeners"**: the Proxy popover in the header shows each domain's expiry or error and one status dot per port; `devhub proxy status` and MCP return the same `certs` and `listeners`. "Advanced routing" in the service editor gains "listen port" and "Upstream address", with a hint when `host` isn't in Other domains; a service's "Open" link uses its domain and listen port. (#65)
- **AI suggestions know the new fields**: AI suggestions can propose `listen` and `upstreamHost` and suggest adding another domain; applying writes the domain first (still with the second confirmation in Let's Encrypt mode) and skips the service if the domain wasn't applied. (#65)

## 0.27.0 — 2026-12-05

**Upgrade notes**: this release changes the server core, so updating the plugin **requires restarting the devhub server** (header "Server restart needed" → "Restart devhub server now", or `devhub server restart`) before the switcher shows uncommitted changes and the last commit time; until then the new UI works without those two details. Managed services and the config file are not affected.

- **Worktrees at a glance**: the services table no longer has a separate Worktree column; the full branch name sits under the project name (never truncated, wrapping when long, with the main checkout marked). A project with several services shows it once on the project row, and services that need no worktree, such as containers, show no branch. (#63)
- **Stack cards grouped by project**: the two overlapping lists (a row of status chips plus one dropdown per project) become one. Each project gets a section titled with its name and branch, followed by the state of its services with in-use and agent claims marked; services that need no worktree go in the last section. "Per-row overrides" stays in its expandable section. (#63)
- **New worktree switcher**: click a branch to open it. It lists only that project's worktrees, is searchable, and shows each one's full branch name, folder, uncommitted changes, agent claim (with the reason) and last commit time; picking one works like the old dropdown. It works with the keyboard and on narrow screens. The CLI equivalent is `devhub worktrees --repo <name> --details`. (#63)

## 0.26.0 — 2026-12-05

**Upgrade notes**: this release changes the server core, so updating the plugin **requires restarting the devhub server** (header "Server restart needed" → "Restart devhub server now", or `devhub server restart`) before reasons are recorded; managed services, the config file and existing claims are not affected. Agents pick up the new guidance in a new session.

- **Claims say why**: when an agent claims a service it adds one sentence on what it is doing and which PR or branch (for example "testing the login flow of PR #60"). The CLI takes `--reason` (on `claim`, `claim renew` and `start`/`restart --here`); MCP requires `reason` when claiming. Older agents that send no reason can still claim, shown as "No reason given". A reason is at most 200 characters and control characters are removed. (#62)
- **See who is doing what**: the line under a service row's lock shows the claim reason, truncated when long, with the full text on hover; the confirm dialog shown when a claim blocks you includes it too. Agents that get blocked see the holder and reason in the message, and so do `devhub claims` and `devhub status` (including the read-only MCP), so they can decide whether to wait or report to you. (#62)

## 0.25.1 — 2026-12-05

**Upgrade notes**: only the admin UI changes, so updating **does not require restarting the devhub server**; reload the admin page after updating the plugin. Managed services and the config file are unaffected.

- **AI suggestions: Enter sends, Shift+Enter adds a new line**: the chat panel and the box opened from an inline ✦ now work like any chat app. Press Enter to send and Shift+Enter for a new line; Enter while an input method is composing only confirms the text. Enter does nothing when the box is empty or a reply is still on its way. Ctrl/⌘+Enter still works, and a hint below the box says so. (#61)

## 0.25.0 — 2026-12-05

**Upgrade notes**: this version changes the server core. After updating the plugin, **restart the devhub server** (header "Restart server" → "Restart devhub server now", or `devhub server restart`); managed services and the config file are unaffected.

- **Antigravity works with AI suggestions again**: on the same terms as Claude Code and Codex, it gets only devhub's read-only tools; your own MCP servers, plugins and hooks are never loaded, and it can't write files or run commands. Your sign-in is reused as is, with no credentials copied. Antigravity uses its default model. Detection checks that the isolation really works, and a version where it doesn't is still marked "cannot isolate MCP" and refused. (#60)

## 0.24.1 — 2026-12-05

**Upgrade notes**: only the admin UI changes, so updating **does not require restarting the devhub server**; reload the admin page after updating the plugin. Managed services and the config file are unaffected.

- **Unusable agents can't be picked, instead of failing on send**: in the AI suggestions agent menu, agents that aren't installed, run an unsupported version or can't isolate MCP are now greyed out with the reason. If the agent you picked before can't be used, the chat panel, the inline ✦ and the Settings panel switch to a usable one (Claude Code first, then Codex). Availability comes from devhub's detection, so an agent becomes selectable again once it can be used. (#59)
- **Clear message when no agent is usable**: the input box and Send are disabled, with a note to install or update Claude Code or Codex, sign in from a terminal, then reopen the panel. The server still refuses unusable agents. (#59)

## 0.24.0 — 2026-12-04

**Upgrade notes**: this version changes the server core. After updating the plugin, **restart the devhub server** (header "Restart server" → "Restart devhub server now", or `devhub server restart`); managed services and the config file are unaffected. The AI suggestions consent terms changed, so if you turned the feature on, **agree again** in Settings → AI suggestions.

- **AI suggestions see the real state but can't change anything**: the agent can now check service status, who holds a port, log tails and the masked config on its own, so answers fit what is actually running. It only gets devhub's read-only tools and every other MCP server is off, so it can't start or stop services or change settings. (#58)
- **Antigravity is paused for AI suggestions**: it can't yet run with only the read-only tools and every other MCP server off (including the full devhub its plugin registers), so the menu marks it "cannot isolate MCP". Use Claude Code or Codex. Codex now runs without reading `config.toml`, so it uses Codex's default model. (#58)
- **Read-only MCP mode**: `devhub mcp --read-only` offers only reading tools and actions; writes, start/stop and anything that needs confirmation never show up and are always refused. Plain `devhub mcp` is unchanged. (#58)

## 0.23.0 — 2026-12-04

**Upgrade notes**: this version changes the server core. After updating the plugin, **restart the devhub server** (header "Restart server" → "Restart devhub server now", or `devhub server restart`) to ask follow-up questions; managed services and the config file are not affected. AI suggestions stay **off by default**.

- **AI suggestions become a chat panel**: every page has a ✦ in the bottom-right corner. Open it to ask, then keep asking follow-ups (for example "Which port then?"); earlier turns are sent along. Switch the agent in the panel header. Drag or collapse the panel; on a narrow screen it goes full screen. The conversation is kept in this browser across page changes and reloads, and + starts a new one. (#57)
- **Ask right next to a service or stack**: service rows, stack cards, the service and stack editors and the settings panel get a ✦ that attaches that service or stack (a 📎 chip you can remove). A failed service (failing health check, port in use, or its last start failed) shows a highlighted "✦ Ask AI" with the question filled in, and the AI sees its current state. (#57)
- **Apply suggestions one by one**: each change is a diff card; press "Apply" and confirm in the card to write it, or "Skip". When the feature is off, ✦ shows how to turn it on and the consent terms. (#57)
- **Follow-ups from the CLI and MCP too**: `devhub ai ask --history <file>` and the `history` parameter of MCP `devhub_ai ask` send the earlier turns, up to 6 turns or about 8,000 characters, with secrets masked. (#57)

## 0.22.0 — 2026-12-04

**Upgrade notes**: this version changes the server core. After updating the plugin, **restart the devhub server** (header "Restart server" → "Restart devhub server now", or `devhub server restart`); managed services are not affected. Existing `repos` settings keep working, and with Orca you get the same list as before, plus worktrees only git can see.

- **Works fully without Orca**: worktrees now come from `git worktree list`, and Orca only adds project names. Worktrees Claude Code, Codex and others create with git show up in the list; worktrees archived in Orca stay hidden. (#56)
- **No more hand-written repos**: when an agent calls devhub from a repo (`claim`, `start`, `status` and so on), devhub remembers that repo, so `--here` just works; a worktree a service has used also leads devhub back to its repo. (#56)
- **Repo list**: “⋯” → “Repo list” in the header shows every repo and its source; save a discovered repo to the list, add one by path, or remove one. The CLI `devhub repo list|add|remove` and MCP `devhub_repo` do the same. The first time an agent uses devhub in a repo that is not saved yet, it asks you whether to add it. (#56)
- **Less git**: git results are cached until `.git` changes instead of being rerun every time; “Refresh worktrees” and `devhub worktrees --refresh` skip the cache and reload right away. (#56)

## 0.21.0 — 2026-12-04

**Upgrade notes**: this release changes the server core. After updating the plugin, **restart the devhub server** (the header's "Server restart needed" → "Restart devhub server now", or `devhub server restart`) for the "backend is not responding" page to start checking automatically. Managed services and the config file are not affected.

- **Start from the "backend is not responding" page and come right back**: press "Open devhub to start the service" and the admin UI asks "Start web with this worktree?" (the currently selected worktree is preselected, and you can pick another). Confirm, and it starts the service and takes you straight back to the original URL, path and query string included. (#55)
- **The "backend is not responding" page waits for the service**: the page checks the service by itself and shows progress (waiting, building, starting), then opens the service as soon as it responds, no manual reload needed. If the start fails, it shows the reason with a "View log" link and stops checking. The proxy answers these checks itself, so they never reach your service; the interval grows over time, slows down in background tabs and stops after 15 minutes. (#55)
- **Starting it by hand in the admin UI also takes you back**: after coming from the error page, even if you cancel the question and press Start on the service row yourself, you are taken back once the service starts. Press "Stay here" if you'd rather not. (#55)
- **Same security as before**: confirming and starting happen in the admin UI, and the admin API's cross-site protection, `server.adminViaProxy` and token settings are unchanged. The return URL must be on the proxy domain or a service host. Detailed failure reasons are shown only to a browser on this machine. (#55)

## 0.20.0 — 2026-12-04

**Upgrade notes**: this release changes the server core, so after updating the plugin, **restart the devhub server** (header "Restart server" → "Restart devhub server now", or `devhub server restart`) to get AI suggestions. The feature is **off by default**; if you don't turn it on, nothing changes. Managed services and the config file are not affected.

- **AI suggestions (off by default)**: press "AI suggestions" in the service editor, the stack editor or the settings panel and ask a config question in plain words (for example "How do I add this project to devhub?"). devhub asks Claude Code, Codex or Antigravity on your computer and shows an explanation, steps and proposed config changes. It uses the agent that started devhub by default, and you can switch in the panel; if the agent isn't installed, is too old or isn't logged in, you're told what to do. (#54)
- **Only on with your consent**: the first time you turn it on in "Settings → AI suggestions" (and whenever you switch to another agent), you see what it will do: run the agent CLI on this machine, possibly read the project directory and system information, use that agent's quota, and which data is sent. It turns on only after you agree; the consent is stored in the config file and can be revoked at any time. While it's off or not consented, the server API refuses too. (#54)
- **Suggestions, never direct edits**: each suggestion is shown as a diff. Tick the ones you want, press "Apply" and confirm once more; only then are they saved through the usual save path, with the usual validation. The agent always runs read-only and can't run commands, sees only the related project, and gets your config with secrets masked; env values are never sent. (#54)
- **Cancellable, with limits**: you see the elapsed time while it runs and can cancel at any time; one question at a time, at most 10 per 10 minutes, 5-minute timeout. The management API needs no token by default, so turning on `devhub server token on` is recommended when you enable AI suggestions. (#54)
- **CLI and MCP too**: `devhub ai status|enable|disable|revoke|ask`, and `devhub_ai` over MCP; enabling and asking both need your explicit consent (`--yes` / `confirm`). (#54)

## 0.19.2 — 2026-12-03

**Upgrade notes**: this release changes the server core, so after updating the plugin, **restart the devhub server** (header "Restart server" → "Restart devhub server now", or `devhub server restart`) to see port holders and where agent actions came from. Managed services are not affected. Records made before the restart don't have the new details and still show just the actor.

- **See who is using a service**: the line under a service's state used to say only "agent · 14m ago"; it now reads "Claude Code · feature/checkout · 14m ago": which agent (the CLI recognizes Claude Code, Codex and Antigravity from its environment) and which worktree it came from (shown as the branch). Claims (🔒) show the same. Hover for the full worktree path, the session and when the claim was made. The automatic recognition doesn't change the session, so claims made before upgrading still hold. (#52)
- **"In use" names the process holding the port**: when a process outside devhub holds the port, the state shows its pid, process name and the worktree its working directory is in, so you no longer have to look it up yourself (Windows shows only pid and name). (#52)
- **Open the site straight from the service row**: while a service is running, the Actions column has "Open", which opens it in a new tab: the proxy URL (HTTPS first) when the service has a proxy path and the proxy is listening, otherwise `http://localhost:<port>/`. (#52)

## 0.19.1 — 2026-12-01

**Upgrade notes**: only the admin UI changes, so updating **does not require restarting the devhub server**. After updating the plugin, reload the admin page and the header shows "Restart server" with a "Restart devhub server now" button. If it still doesn't appear after reloading (for example, the running server is an older version with a different core), run `devhub server restart` once in a terminal; from then on you can restart straight from the UI. Managed services, your config and agent sessions that are already open are not affected.

- **The restart button is always there once a newer version is installed**: when the plugin was already updated to the latest version but the running devhub server was still an older one (for example running 0.17.0 with 0.19.0 installed), the header showed no "Restart server" pill because both versions had the same core, and the version tag said a restart was needed without offering any button. Now, whenever the installed version differs from the running one, the header shows "Restart server", and both its popover and the version tag's popover offer "Restart devhub server now". (#51)
- **Update other agents from the version tag**: when the Codex or Antigravity plugin is outdated, tick it in the version tag's popover and press "Update and restart" ("Update selected" when no restart is needed); after the update you're asked whether to restart the devhub server. (#51)

## 0.19.0 — 2026-12-01

**Upgrade notes**: only adds the npm installer and documentation, so updating **does not require restarting the devhub server**. Installed plugins keep working; managed services, your config and agent sessions that are already open are not affected.

- **Install the devhub plugin with one command**: `npx @vantist/devhub install` looks for Claude Code (`claude`), Codex (`codex`) and Antigravity (`agy`) on PATH and runs the official plugin install commands for each one it finds; agents it doesn't find are skipped with a note. Use `--claude`, `--codex` or `--agy` to install for specific agents only, and `--dry-run` to just list the commands it would run. (#50)
- **Updating and removing work the same way**: `npx @vantist/devhub update` and `npx @vantist/devhub uninstall` run each agent's official update and removal commands. The installer edits no agent config file and has no dependencies or install scripts; it is published together with the plugin at the same version, with npm provenance so you can verify where it was built. (#50)

## 0.18.1 — 2026-12-01

**Upgrade notes**: only adds the docs site and updates documentation links, so updating **does not require restarting the devhub server**. An already open admin UI picks it up after a page reload; managed services, your config and agent sessions that are already open are not affected.

- **New docs site**: <https://devhub.vantist.dev/docs/> offers the documentation in Traditional Chinese, English, Japanese and Korean, from the same `docs/` you can read on GitHub, with full-text search, dark mode and an "Edit this page" link on every page; the intro page's navigation gains a "Docs" entry. (#49)
- **Japanese and Korean docs are complete**: all 12 documents (installation, using the UI, configuration reference, HTTPS reverse proxy, using devhub with agents, CLI parity, Windows, troubleshooting and more) now exist in Japanese and Korean, with technical terms, commands and code kept in the original; the Japanese and Korean pages share the English UI screenshots with the English pages. (#49)
- **Documentation links in the UI and on the intro page point to the docs site**: the documentation link in the admin UI's "no worktree source" explanation now opens the page in the matching language on the docs site (the Japanese and Korean UI used to link to the English docs); the links in the README, the intro page and the "what to tell your agent" page now use docs site URLs too. (#49)

## 0.18.0 — 2026-12-01

**Upgrade notes**: only agent guidance, the CLI, MCP and the SessionStart hint changed, so updating **does not require restarting the devhub server**. Agent sessions that are already open see the new hint and guidance after they are reopened.

- **Agents switch worktrees instead of opening another port**: the skill, MCP descriptions and CLI help now say devhub manages your local servers, one instance per service. When a service already runs from another worktree (or the main checkout), `devhub status` shows where; to verify in its own worktree an agent runs `devhub restart --here` to switch the service over, and `release` afterwards lets others switch it back. It no longer starts a second server or changes the port. A service held by another session, or used by a stack on another worktree, still makes the agent stop and report instead of taking it over or forcing a switch. (#47)
- **Session start says the project is managed by devhub**: when devhub is running and the project of the current directory has services, the hint lists each service's key, port and the worktree it runs from, and tells the agent to run `devhub restart --here` before testing. Nothing is added when devhub is not running or cannot be queried. Claude Code and Antigravity both get it. (#47)
- **New `devhub service suggest` detects a project that is not in devhub yet**: read-only; it scans the current project and lists each candidate service with a prefilled config (key, cwd, cmd, port, path, health check, envFile, dependency install step), the evidence behind it and a confidence level, and writes no config. It covers Node (Vite, Next, Nuxt, Astro, SvelteKit, Angular, Express and more, including `PORT` from `.env`), .NET (`launchSettings.json`), Python (Django, FastAPI, Flask), compose files and Procfiles. In MCP it is `devhub_service` `suggest`. (#47)
- **Session start suggests adding an unregistered web project**: when the project is a git repo, devhub is running, no service is registered and it looks like a web project, the hint tells the agent to run `service suggest` when it needs to start a server to verify, show you the prefilled config and ask whether to add it. `service add` runs only after you confirm; nothing is added without it. (#47)
## 0.17.0 — 2026-12-01

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected); the admin page shows "restart needed" and "Restart now" does it. Config files are not converted, and agent sessions that are already open are not affected.

- **Source directory reorganized, behavior unchanged**: the 40-odd `.mjs` files that used to sit in the repository root are now grouped by purpose into `src/server/`, `src/cli/`, `src/shared/` and `src/ui/`, and `services.example.json` moved to `config/`. No feature changed; files only moved, which is why one restart is needed. (#45)
- **Running from a clone works as before**: `devhub.mjs` stays in the root, so `node devhub.mjs`, `npm start`, the `devhub` command from `npm link`, and each agent's plugin, MCP and SessionStart hook settings keep working with no change to any command or document. (#45)
- **Updating does not break a running older server**: a devhub server still running the old layout keeps using its own runtime copy and is unaffected until you restart it onto the new layout. (#45)

## 0.16.1 — 2026-12-01

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). Config files are not converted, and agent sessions that are already open are not affected.

- **The "New version x.y.z" pill gets an "Update and restart" button**: the popover lists the devhub installed for each agent on this computer (Claude Code, Codex, Antigravity, and the git clone when devhub runs from one) with its version, marking the one the server uses and the ones that are "outdated" (for example an Antigravity still on an old version now shows up). Tick them and press "Update and restart"; the page confirms which commands will run, then shows each step's progress and an output summary. Once the source the server uses is updated and the new version is ready, it goes straight into the "restart devhub server now" confirmation. (#44)
- **What runs on your behalf are each agent's official update commands**: the plugin update for Claude Code and Codex, a reinstall for Antigravity, and `git pull --ff-only` for a git clone; no agent settings file is modified, nothing is elevated, and only the agents you tick are updated. With only the Claude app installed and no `claude` command, it tells you to update in the app with `/plugin` instead. If any step fails it shows the reason and the manual steps, the other agents are not affected, and nothing is left stuck; the operation is written to the audit log. (#44)
- **CLI and MCP get the same**: `devhub plugin list` shows each agent's plugin status and `devhub plugin update <agent> --yes` (or `--all`) updates them for you; in MCP, `devhub_plugin` has `list` and `update` (needs the user's consent), and agents only use it when you ask them to update devhub. See [Updating plugins from the admin UI](docs/en/agents.md#updating-plugins-from-the-admin-ui). (#44)

## 0.16.0 — 2026-12-01

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). Config files are not converted, and agent sessions that are already open are not affected.

- **Active warning when a service runs from a deleted worktree**: when a service is still running but its worktree was deleted (or is no longer listed by Orca or `repos`), the worktree dropdown on the service and project rows turns orange and is tagged "Worktree deleted" (hover for details), and the header gains an "N service(s) on a deleted worktree" pill, so you no longer have to open the dropdown to find out. Nothing is reported while the worktree source is temporarily unreadable; a directory that no longer exists always counts as deleted. (#43)
- **One-click switch or stop**: the warning offers "Switch and restart…", which asks which worktree to use (the main checkout by default) before restarting; the project row handles all affected services at once, and you can also just stop them. A service claimed by an agent still needs an explicit override. Both are written to the [activity log](docs/en/usage.md#activity-log) with a note that the old worktree was deleted. (#43)
- **Agents see it too**: `devhub status` (text, and `worktreeMissing` in `--json`), the MCP `devhub_observe status` and the session-start hint all point it out and advise asking the user before switching with `devhub restart <service> --worktree <path>` or stopping with `devhub stop`; the skill explains what to do. (#43)

## 0.15.9 — 2026-12-01

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). Config files are not converted, and agent sessions that are already open are not affected.

- **Fixed an occasional "nothing happened" on Windows after starting or restarting the devhub server**: when the devhub server is launched in the background (`devhub server start`, or Restart now in the UI), the parent process still held `server.log` open on Windows, so the cmd.exe created through WMI sometimes failed to open it because of a sharing violation and the whole command silently never ran — showing up as a start timeout, or a failed restart with no reason. The parent now writes its first message and closes the file before cmd.exe opens it. (#42)
- **`waitedMs` reported by `--wait-claim` is now the real elapsed wait**: it used to sum only the sleeps and ignored the time each retry request took, so it came out shorter than reality when the server was busy; it now runs from sending the request to getting the claim or giving up. (#42)

## 0.15.8 — 2026-12-01

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). Config files are not converted, and agent sessions that are already open are not affected.

- **Path fields in the service editor can be picked directly**: working directory, envFile, copy, the working directory of prestart steps, compose file and build context get a "Browse…" button. It opens a native dialog on the computer running devhub, starting at the root of the project's currently selected worktree (the main checkout if none); the result is converted to the relative path the field expects, picking outside the project is refused with an explanation, you can still edit the field by hand, and without a native dialog it says why and asks you to type the path. The copy and deps directories on the worktree initialization page work the same way. (#41)
- **Every path field's label names its base**: working directory and envFile are relative to the project root, service-level copy is relative to the service's working directory (anything outside it is written with a leading `/`), and a compose file or context without a project is an absolute path; when the working directory changes and copy has entries relative to it, the editor reminds you to re-check them. (#41)
- **A service's `path` is now labelled "Proxy path (URL prefix)" in the UI**: it is the URL prefix the HTTPS proxy uses to reach the service (for example `/myapp-api`), not a file path, and the field hint says so; the config field name is unchanged. (#41)
- **The own-certificate file, private key file and certificate directory in the settings panel can be picked too, and shown in Explorer/Finder**: a picked path must still be under your home directory, the same validation as saving; see the [usage guide](docs/en/usage.md#path-fields-and-browse) for the full list of paths in the UI. (#41)

## 0.15.7 — 2026-12-01

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). Config files are not converted, and agent sessions that are already open are not affected.

- **The proxy's “no route” reply is now a friendly page**: opening a path with no service in a browser (for example a mistyped URL or a service you have not added yet) no longer shows a single `no route` line. It shows a page that lists the services configured now with their state (clickable), a button to open the admin UI, and how to add a service. If you assign `/` to a service nothing changes for you: that service answers as soon as it exists. Non-browser requests such as curl still get a short text reply and 404. (#40)
- **The proxy error page (service not started, unreachable) now follows the browser language in Traditional Chinese, English, Japanese and Korean**: it used to be Traditional Chinese only. It matches the admin UI's look, is self-contained (no external resources) and shows no configuration besides the port. (#40)
- **With no service on `/`, the domain's home page opens the admin UI**: after you set up a domain and HTTPS, `https://<domain>/` redirects to the admin UI at `/devhub/`; if you turned off “Allow opening the admin UI through the proxy host”, it shows an explanation page on how to turn it on and says you can use `http://127.0.0.1:4999` meanwhile. Nothing changes if you assign `/` to a service. (#40)
- **The admin UI now suggests the proxy domain once the HTTPS proxy is usable**: when you open the admin UI from `http://127.0.0.1:4999` and the proxy is running with a valid certificate, a notice below the header offers the new address with a one-click button; if opening it through the proxy is not allowed yet, it explains the trade-off before offering “Allow and open”. You can dismiss it (remembered per browser); it is not shown when you already use the proxy domain, the certificate failed or the proxy is unhealthy. (#40)
- **The “no worktree source” notice is now a header pill**: the long orange text below the header became a “worktree source” pill in the header (orange when something is wrong, green for the git source, hidden when Orca works) that opens the reason and the fix, including the config file location and a link to the guide; a dismissible notice card also appears the first time and again when the reason changes. (#40)
- **Fixed: on Windows a missing `orca` still showed the raw cmd text**: when cmd says the command is “not recognized as an internal or external command” (in any language), devhub now treats it as a missing command and shows its own four-language explanation. (#40)

## 0.15.6 — 2026-12-01

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). Config files are not converted, and agent sessions that are already open are unaffected. **Behavior change**: DuckDNS's "set the A record to 127.0.0.1 automatically" is now on by default (an absent `tls.duckdnsSetIp` counts as on); an explicit `false` in your config stays off.

- **The DuckDNS A record is now set automatically by default**: a local development domain always points to `127.0.0.1`, so when you test the connection or request a certificate and the A record in public DNS isn't `127.0.0.1`, devhub sets it, waits for it to take effect (up to about 30 seconds) and re-checks resolution; you no longer have to set it at duckdns.org yourself. The option moved to the advanced section of the settings panel and is ticked by default; turn it off only if you use that subdomain for something else. (#39)
- **"Test connection" now tells why host name resolution fails**: it queries public DNS for the A record and separates "public DNS has no A record", "the A record isn't `127.0.0.1`" and "public DNS already says `127.0.0.1` but this computer can't resolve it". For the last one it then asks your local DNS directly: if the name was queried before the A record was set and the old "no record" answer is still cached (negative caching), it tells you how many minutes until it takes effect and the command to flush the DNS cache, and does not suggest hosts; only a failure that persists and is not a cache (DNS rebinding protection) suggests editing the hosts file. Before, it suggested hosts whatever the cause. (#39)
- **When devhub will not (or could not) update DNS, it says so**: if you turned automatic setting off, use Cloudflare (you always manage the A record yourself), or an update fails, the test result, the settings panel, the certificate request log and error messages state that devhub will not (could not) update your DNS records, and what you have to do yourself (set it at duckdns.org or under Cloudflare DNS → Records). With automatic setting off the test result offers a one-time "Set A record now" button; in the CLI it is `devhub tls test --set-ip --yes`, and in MCP `devhub_tls test` with `setIp` and `confirm` (it changes public DNS, so the user must agree). (#39)
- **The hosts file path follows your platform**: `C:\Windows\System32\drivers\etc\hosts` on Windows (edit it as Administrator), `/etc/hosts` on macOS and Linux (needs sudo); the settings panel, CLI, MCP and the HTTPS proxy, troubleshooting and Windows docs agree, and the UI is available in Traditional Chinese, English, Japanese and Korean. (#39)

## 0.15.5 — 2026-12-01

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). Config files are not converted, and agent sessions that are already open are not affected.

- **Author and website now show on each agent's plugin page**: the Claude Code plugin page no longer says "unknown developer" and shows the author vantist; the Codex plugin page's "Website" is no longer "unavailable" and links to https://devhub.vantist.dev; Antigravity also gains the author, website, source and license. Existing installs see this only after updating to this version. (#38)
- **The update check now finds its source from the repository field**: with the plugin's website pointing at devhub.vantist.dev, version checks still read new versions from the DevHub repo on GitHub. (#38)

## 0.15.4 — 2026-12-01

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). Config files are not converted, and agent sessions that are already open are not affected.

- **Fixed: Windows machines with only the Claude desktop app could not restart the devhub server from the admin UI**: the restart now always uses the absolute paths of the running node and the plugin instead of relying on PATH; when `npm` is not on PATH it uses the npm shipped with node, and when neither exists it says why and what to do instead. (#37)
- **A failed restart no longer leaves the UI stuck on "restarting"**: when the restart process fails or times out, the lock is released at once, the admin UI shows the reason (taken from `server.log`), the audit log and `server.log` record it too, and you can simply try again. (#37)
- **Agents can operate devhub on machines without `devhub`, `node` or `claude` commands**: the start-up hint, the skill and the docs now give absolute-path forms that do not depend on PATH, plus the MCP alternative; the Windows doc gains "Machines with only the Claude desktop app"; without a `claude` command the plugin update notice tells you to update from the `/plugin` screen in the Claude app. (#37)

## 0.15.3 — 2026-12-01

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). Config files are not converted. This release has no functional changes; it prepares for a later source-directory reorganization.

- **Preparation for the source-directory reorganization, no change in use**: the server, the update check and the admin page no longer assume all program files sit in the root directory, so installed versions can upgrade smoothly and the admin page keeps working when the directory layout is reorganized later. (#36)

## 0.15.2 — 2026-12-01

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). Config files are not converted. Until the restart, the running older server cannot read the new version heading format, so the "what changed" section of the new-version notice stays empty for a while and returns after the restart.

- **The changelog is now user-facing, with a source link on every entry**: each version heading carries its release date, each entry explains what it means for you and what to do (for example whether to restart), and links to its commit; new entries that are not merged yet link to the PR. (#33)
- **The new-version notice and CLI show release dates and links**: "What changed" in the admin UI and `devhub plugin check` show each version's release date, and the commit and PR links inside can be clicked (only links into the DevHub repo are allowed); the website changelog page also shows the date and commit links. (#33)

## 0.15.1 — 2026-12-01

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). Config files are not converted, and agent sessions that are already open are unaffected.

- **Fixed garbled error messages from external commands on Windows**: without Orca installed, the header hint used to show garbled text (Traditional Chinese Windows reports errors in Big5, which was read as UTF-8). Output from external commands such as orca, git, podman, docker and glab is now shown correctly using the system encoding, and so are service logs and container logs; macOS and Linux are unaffected. ([`453f2b9`](https://github.com/vantist/DevHub/commit/453f2b9))
- **A missing command now shows devhub's own localized hint**: when the orca command cannot be found, the header says "the orca command was not found; make sure it is installed and on PATH, or set the `ORCA_CLI_COMMAND` environment variable" (in all four languages) instead of the system's raw message. ([`453f2b9`](https://github.com/vantist/DevHub/commit/453f2b9))
- **No more empty dropdowns when there is no worktree to choose**: with no worktree source, or a project that has no worktree, service rows, project rows (including "Mixed") and the stack editor show "—" instead; nothing changes when worktrees exist. ([`453f2b9`](https://github.com/vantist/DevHub/commit/453f2b9))

## 0.15.0 — 2026-12-01

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). Config files are not converted, and agent sessions that are already open are unaffected.

- **Fixed: after entering a DNS token in the settings panel and pressing "Apply", the field was emptied and the label still said "not set"**: with the env file path left blank the whole apply was rejected, so the token was never written. Now a blank path means the default path (the default is shown under the field); after writing, the token is read back to confirm, and a failure (path not writable, permissions, unreadable) shows a clear error with the file path and keeps the token you typed so you can retry; on success the input is emptied (never echoed), the label switches to "set", the panel says the token was saved and stays open. ([`3a88782`](https://github.com/vantist/DevHub/commit/3a88782))
- **The env file path can be picked**: a new "Browse…" button opens the system file dialog on the computer running devhub (macOS, Windows, `zenity`/`kdialog` on Linux). It gets only the path and never reads the file; with no desktop or no such program it says so and falls back to typing. ([`3a88782`](https://github.com/vantist/DevHub/commit/3a88782))
- **A saved location can be shown in the file manager**: the path under the token label and the certificate directory is now a link that shows the file in Finder/Explorer; only the env files and certificate directory in the settings can be opened, never an arbitrary path. ([`3a88782`](https://github.com/vantist/DevHub/commit/3a88782))
- **The certificate directory shown matches the real one**: the panel shows the full path in use. A newly created Windows config now keeps the certificates next to the token file in `%APPDATA%\devhub` by default; **existing configs are not changed** (Windows users already using `~/.config/devhub/certs` keep their certificates where they are). ([`3a88782`](https://github.com/vantist/DevHub/commit/3a88782))
- **DuckDNS-only items are labelled**: "Set the A record to 127.0.0.1 before requesting" and "TXT resolvers" now say "DuckDNS only". ([`3a88782`](https://github.com/vantist/DevHub/commit/3a88782))

## 0.14.0 — 2026-12-01

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). Config files are not converted, and agent sessions that are already open are unaffected.

- **The admin UI is available in Traditional Chinese, English, Japanese and Korean**: a language menu in the header switches instantly without a reload. The default follows the browser language, and your choice is remembered in the browser. Error messages returned by the server are still in Traditional Chinese for now; CLI, MCP and API output is unchanged. ([`609c35d`](https://github.com/vantist/DevHub/commit/609c35d))

## 0.13.1 — 2026-12-01

**Upgrade notes**: only the text agents read changes, so **no devhub server restart is needed**. An already-open agent session sees the new text after it is reopened.

- **Agent instructions rewritten in English**: the skill, MCP tool descriptions, `/devhub:*` commands and the startup hint are now in English, which agents follow more reliably; CLI messages and user docs are unchanged. ([`c7fffb2`](https://github.com/vantist/DevHub/commit/c7fffb2))
- **A leaner skill**: the main file shrank from 128 to 94 lines, with details moved to reference files that agents read only when needed. ([`c7fffb2`](https://github.com/vantist/DevHub/commit/c7fffb2))
- **Agents ask you less**: they only ask before operations that need your approval, and handle the rest (restart, claim, reading logs, `env`, and so on) themselves. ([`c7fffb2`](https://github.com/vantist/DevHub/commit/c7fffb2))
- **Shorter MCP tool descriptions**: behavior, parameters and exit codes are unchanged. ([`c7fffb2`](https://github.com/vantist/DevHub/commit/c7fffb2))

## 0.13.0 — 2026-12-01

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). Config files are not converted; old config files keep working.

- **"Start / restart / stop all" for stacks and projects now runs in parallel**: services with no dependency on each other start at the same time, which is faster; stop and restart go in reverse dependency order (downstream first). **Behavior change**: services without `dependsOn` no longer wait for each other in order; set `dependsOn` when order matters, or set `stackConcurrency` to `1` to go back to one at a time. ([`ecd8c91`](https://github.com/vantist/DevHub/commit/ecd8c91))
- **A failure only affects what depends on it**: when a service fails to start, the services that depend on it are not started and are marked `blocked` with the reason, while unrelated services finish as usual; CLI and MCP exit codes and output format are unchanged. ([`ecd8c91`](https://github.com/vantist/DevHub/commit/ecd8c91))
- **New setting `stackConcurrency`**: limits how many services start at once (default 4) so a big stack does not overload the machine. See the [configuration reference](docs/en/configuration.md#field-reference) and [usage guide](docs/en/usage.md#stacks). ([`ecd8c91`](https://github.com/vantist/DevHub/commit/ecd8c91))

## 0.12.1 — 2026-12-01

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). Config files are not converted; an already-open agent session sees the new MCP and CLI text after it is reopened.

- **A version label always visible in the header**: the running version (for example `v0.12.1`) is shown next to the devhub title. Click it to see the installed version (with a note that a restart is needed when it differs from the running one) and links to that version's GitHub Release and changelog. The label stays when update checks are disabled (`DEVHUB_NO_UPDATE_CHECK=1`). ([`9aab6a7`](https://github.com/vantist/DevHub/commit/9aab6a7))
- **The new-version notice lists what changed**: the "new version" and "restart the server" notices list the highlights of every version between yours and the new one, mark which versions need a restart, expand to the full text, and link to the changelog on the website. If the changelog cannot be fetched, that section is simply left out and nothing else is affected. ([`9aab6a7`](https://github.com/vantist/DevHub/commit/9aab6a7))
- **CLI and MCP show what changed too**: `devhub plugin check` lists each version's highlights and the changelog link when a new version exists; `--lang en` gives the English text and `--json` gives the full content. ([`9aab6a7`](https://github.com/vantist/DevHub/commit/9aab6a7))
- **Dialog titles and button bars stay put**: in the service editor, stack editor, worktree initialization, settings and other long dialogs, the title and bottom buttons no longer scroll away; only the middle scrolls, including in mobile browsers. ([`9aab6a7`](https://github.com/vantist/DevHub/commit/9aab6a7))

## 0.12.0 — 2026-11-30

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). Config files are not converted, and agent sessions that are already open are unaffected.

- **Restart the devhub server from the admin UI**: the "restart the server" notice has a new "Restart devhub server now" button. It asks for confirmation first (only the devhub server restarts, managed services are unaffected, the proxy and UI drop for a few seconds), then the page reloads by itself; after 90 seconds it suggests running `devhub server status` and checking `server.log`. A server that was not started with the `devhub server` command cannot use the button; stop it yourself and run `devhub server start`. CLI and MCP already had `server restart`; see the [CLI and UI parity table](docs/en/cli-parity.md). ([`55691bb`](https://github.com/vantist/DevHub/commit/55691bb))

## 0.11.2 — 2026-11-30

**Upgrade notes**: only wording changes, so **no devhub server restart is needed**.

- **Product positioning restated**: the homepage, README and plugin descriptions now say "a local dev tool for AI-agent-driven development", and the getting-started page gains example prompts for scheduled automatic restarts and post-initialization commands; no functionality changed. ([`786552c`](https://github.com/vantist/DevHub/commit/786552c))

## 0.11.1 — 2026-11-30

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). Config files are not converted. Refresh the UI to see the new labels; an already-open agent session sees the new MCP and CLI text after it is reopened.

- **DNS provider tokens are always entered by you in the UI, never handled by the agent**: the Cloudflare and DuckDNS token fields in the settings panel say "enter it only here; do not paste it into the chat", and MCP and the docs tell agents to ask you to enter a token in the admin UI (Settings → Certificates, Let's Encrypt → DNS provider) when one is needed. ([`5db62ff`](https://github.com/vantist/DevHub/commit/5db62ff))
- **Missing or rejected tokens now tell you where to enter them**: when a token is not found, Cloudflare answers 401/403 or DuckDNS refuses, the error messages of certificate requests, `tls test` and `proxy status` include where to enter it; messages never contain the token. ([`5db62ff`](https://github.com/vantist/DevHub/commit/5db62ff))
- **The two kinds of token are clarified**: the CLI's `--token-stdin`, `--token-file` and `--clear-token` still work (for you to use in your own terminal) and agents do not run them for you; the admin API token (`devhub server token`) is a separate thing. ([`5db62ff`](https://github.com/vantist/DevHub/commit/5db62ff))
- **Docs fixes**: the settings panel screenshot is updated, and the claim in [HTTPS reverse proxy](docs/en/https-proxy.md#settings-panel) that "TLS settings are not available in the CLI" is corrected. ([`5db62ff`](https://github.com/vantist/DevHub/commit/5db62ff))

## 0.11.0 — 2026-11-30

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). The config file is converted automatically at startup (backed up first as `.bak-<time>`; only optional fields are added and data is unchanged); after conversion, older devhub versions can no longer open it. An already-open agent session sees the new MCP and CLI text after it is reopened.

- **Worktree initialization can run commands after copying and dependencies (`run`)**: for local-only setup that cannot be copied, such as a file that git tracks but the main checkout has modified locally (a new worktree gets the git version, so the frontend renders blank). It is recorded and run once per worktree only after everything succeeds, and `worktree-init apply --force` reruns it; if any command fails the service does not start, the reason goes to the service log, and it retries on the next start. It can be set per project and per service, with a `run` field in both the worktree initialization page and the service editor. Rules and examples: [worktree initialization](docs/en/configuration.md#worktree-initialization). ([`209aee7`](https://github.com/vantist/DevHub/commit/209aee7))

## 0.10.0 — 2026-11-30

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). The config file is converted automatically at startup (backed up first as `.bak-<time>`; only optional fields are added and data is unchanged); after conversion, older devhub versions can no longer open it. An already-open agent session sees the new MCP and CLI parameters after it is reopened.

- **Scheduled service restarts**: services gain an optional `restartAt` field (fixed daily times such as `["04:00", "13:30"]`), handy for dev servers whose license expires every day. Only running services restart; services claimed by an agent are skipped, and times missed while the computer slept or devhub was not running are not made up. Every automatic restart and skip is written to the activity log, and the service row shows "next restart". Rules: [scheduled restarts](docs/en/configuration.md#scheduled-restart). ([`b5c5b4b`](https://github.com/vantist/DevHub/commit/b5c5b4b))
- **Settable from the UI, CLI and MCP**: the service editor has a new "Scheduled restart" section; the CLI uses `devhub service restart-at <service> [list|add|remove|set|clear] [HH:MM ...]` and MCP uses `restart-at` on `devhub_service`; changes take effect immediately. For agents, see [for agents](docs/en/agents.md#scheduled-restart-for-agents). ([`b5c5b4b`](https://github.com/vantist/DevHub/commit/b5c5b4b))

## 0.9.3 — 2026-11-30

**Upgrade notes**: only the admin UI changes, so **no devhub server restart is needed**; just refresh the page.

- **Row highlight in the service table**: hovering a stack row, a service row inside a stack or a single-service row tints that row slightly so you can tell where you are; keyboard focus on a button inside a row gives the same cue, and touch devices do not get a stuck highlight. ([`54cf510`](https://github.com/vantist/DevHub/commit/54cf510))

## 0.9.2 — 2026-11-30

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). Config files are not converted, and project-level settings you already saved keep working.

- **"Apply suggestions" for worktree initialization now prefers the service level**: files that belong to a single service (for example `appsettings.Development.json` in that service's folder) and dependency folders are suggested at the service level, and the project level keeps only what several services share. On the settings page, "Apply suggestions" first puts the service-level suggestions on each service row (marked "unsaved"), and "Save" writes them together. ([`0b5ba3b`](https://github.com/vantist/DevHub/commit/0b5ba3b))
- **API, CLI and MCP suggestion results include service-level entries**: `suggest` now returns `serviceProposals` (write them with `service update`), while `proposal`, `copy` and `deps` contain only project-level entries. ([`0b5ba3b`](https://github.com/vantist/DevHub/commit/0b5ba3b))

## 0.9.1 — 2026-11-30

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). The config file is converted automatically at startup (backed up first as `.bak-<time>`; only optional fields are added and data is unchanged); after conversion, older devhub versions can no longer open it. An already-open agent session sees the new MCP and CLI parameters after it is reopened.

- **Worktree initialization suggestions are now per service**: only projects that have services are considered, and the scope shrinks to each service's folder and its `envFile`, instead of scanning every ignored file in the repo, so there are far fewer candidates. For a single service use `devhub worktree-init suggest --service <service>`. ([`74151ac`](https://github.com/vantist/DevHub/commit/74151ac))
- **Service-level worktree initialization settings**: a service can set an optional `worktreeInit`, merged with the project-level settings (copy lists are combined); the service editor gains a matching section with one-click "Apply suggestions". Existing settings and behavior are unchanged. Rules: [worktree initialization](docs/en/configuration.md#worktree-initialization). ([`74151ac`](https://github.com/vantist/DevHub/commit/74151ac))
- **Worktree initialization has its own settings page**: a new header button opens one card per project where you can view and edit the project-level settings, see which services override them and what takes effect after merging; "Apply suggestions" is only a helper and nothing is saved until you confirm. ([`74151ac`](https://github.com/vantist/DevHub/commit/74151ac))

## 0.9.0 — 2026-11-30

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). The config and state files are converted automatically at startup (backed up first as `.bak-<time>`; only optional fields are added and data is unchanged); after conversion, older devhub versions can no longer open them. An already-open agent session sees the new MCP tool and CLI commands after it is reopened.

- **New worktrees are initialized automatically**: the first time you start a project's services in a worktree, devhub copies git-ignored config files from the main checkout (for example `.env*` and `appsettings*.json`; the scope comes from `worktreeInit.<project>.copy` and a `.worktreeinclude` file in the project root, and existing files are not overwritten) and handles `node_modules`: when the lockfile matches the main checkout it links to it (a junction on Windows, no developer mode needed), otherwise it installs for real, and it converts automatically after a branch switch. Each folder can be `auto`, `install` (for example Next.js/Turbopack do not accept links outside the worktree) or `off`; for dotnet, uv and go it only suggests commands. Projects with no setting behave exactly as before. See [worktree initialization](docs/en/configuration.md#worktree-initialization). ([`5bc7a70`](https://github.com/vantist/DevHub/commit/5bc7a70))
- **`devhub worktree-init` and the admin UI panel**: the CLI and MCP `devhub_worktree_init` can generate suggestions for all projects at once (paths only, file contents are never read), write settings in bulk and redo an existing worktree by hand; "More → Worktree initialization" in the admin UI lists every project's suggestions so you can tick and apply them together, and already-configured projects are never overwritten. ([`0b796ee`](https://github.com/vantist/DevHub/commit/0b796ee))
- **The website gains a changelog page**: the homepage shows the current version number, and Chinese and English changelog pages are new. ([`2b3a88b`](https://github.com/vantist/DevHub/commit/2b3a88b))
- **The HTTPS proxy recommendation is now Let's Encrypt**: the docs recommend Let's Encrypt (DuckDNS/Cloudflare), keep the local self-signed CA as a fallback, and add a comparison table of the modes. ([`0025930`](https://github.com/vantist/DevHub/commit/0025930))

## 0.8.0 — 2026-11-30

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). Config files are not converted. An already-open agent session loads the new MCP and hook after it is reopened; Codex and Antigravity must be reinstalled (see [for agents](docs/en/agents.md)) to get automatic registration.

- **Codex and Antigravity register the MCP server automatically**: after installing the plugin you no longer run `codex mcp add` or `agy mcp add` by hand. Codex supports this from about 0.147.0; older versions get only the skill and must register MCP by hand. Note: Codex does not load hooks, so it still has no SessionStart hint; both start the MCP server in the plugin folder, so pass the `cwd` parameter when you use `here`. ([`b9c70ab`](https://github.com/vantist/DevHub/commit/b9c70ab))
- **Antigravity gets the SessionStart hint too**: it behaves like Claude Code (including autoStart), and Claude Code is unaffected. ([`b9c70ab`](https://github.com/vantist/DevHub/commit/b9c70ab))
- **New `SECURITY.md`**: explains how to report vulnerabilities privately through GitHub; only the latest version is supported. ([`b9c70ab`](https://github.com/vantist/DevHub/commit/b9c70ab))
- **Fixed: on Windows, restarting the devhub server lost track of services**: the service used to show "occupied" after a restart; it is now picked up as usual with the same pid. ([`a685f3b`](https://github.com/vantist/DevHub/commit/a685f3b))
- **Fixed: relative volumes for containers on Windows**: in `./seed:/seed` the container side used to be turned into backslashes; now only the host side is converted. ([`a5f911d`](https://github.com/vantist/DevHub/commit/a5f911d))
- **Windows is now part of the required automated tests**: the tests are cross-platform, so later versions pass every test on Windows too. ([`379d892`](https://github.com/vantist/DevHub/commit/379d892))

## 0.7.0 — 2026-11-30

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). Config files are not converted; an already-open agent session sees the new MCP parameters after it is reopened. **The release location changed**: from 0.7.0 on, releases are published only on GitHub and the old source is no longer updated, so **existing users must migrate themselves** (see "Releases move to GitHub" below).

- **Releases move to GitHub**: the repo moved to <https://github.com/vantist/DevHub> and the old code base is no longer updated. Install with the short form: `claude plugin marketplace add vantist/DevHub`, `codex plugin marketplace add vantist/DevHub`, `agy plugin install https://github.com/vantist/DevHub`. **If you installed from the old source**, the 0.6.x update check cannot reach the new version and will not prompt you; run the commands below: ([`66b44f6`](https://github.com/vantist/DevHub/commit/66b44f6))

```sh
# Claude Code (takes effect after reopening)
claude plugin marketplace remove devhub
claude plugin marketplace add vantist/DevHub
claude plugin install devhub@devhub

# Codex
codex plugin marketplace remove devhub
codex plugin marketplace add vantist/DevHub
codex plugin add devhub@devhub

# Antigravity
agy plugin install https://github.com/vantist/DevHub
```

  Config files, services and the audit log (`~/.config/devhub`) are not affected; if you enabled `autoUpdate`, run `devhub plugin autoupdate on` once more after migrating and the leftover old source in `settings.json` is replaced with `vantist/DevHub` (other settings are kept). From 0.7.0, when `devhub plugin check` and the SessionStart hook find that the marketplace source registered in Claude Code is not `vantist/DevHub` (a local folder excepted), they include these migration commands. Details: "Migrating from the old source" in [for agents](docs/en/agents.md).
- **The update check now reads GitHub directly**: `devhub plugin check`, the SessionStart hook and the admin UI no longer need git; they fall back to git only when GitHub cannot be reached. ([`66b44f6`](https://github.com/vantist/DevHub/commit/66b44f6))
- **Claims can wait: `--wait-claim <duration>`**: when another session holds a claim, you can wait until it is released or expires and then continue (same format as `--ttl`, up to 30 minutes); on timeout it still exits with 5 and says how long it waited and who holds the claim. The MCP parameter is `waitClaim` (up to 5 minutes). Behavior is unchanged without it. ([`ae0d5fc`](https://github.com/vantist/DevHub/commit/ae0d5fc))
- **Now under the MIT license**: a `LICENSE` file is added and the license is shown in `package.json`, the plugin info, the README and the homepage. ([`26e63cb`](https://github.com/vantist/DevHub/commit/26e63cb))
- **Automated tests and releases**: GitHub Actions runs the tests on macOS, Linux and Windows plus CodeQL scanning, and pushing a `vX.Y.Z` tag creates the GitHub Release automatically; the homepage is now published with GitHub Pages and the address is still `devhub.vantist.dev`. ([`66b44f6`](https://github.com/vantist/DevHub/commit/66b44f6))
- **Neutral names in examples and docs**: examples, tests and docs use names such as `demoapi` and `web`, and notes specific to one network environment are removed. ([`66b44f6`](https://github.com/vantist/DevHub/commit/66b44f6))

## 0.6.0 — 2026-11-30

**Upgrade notes**: **no devhub server restart is needed**, and config files are not converted. An already-open agent session sees the new MCP tools after it is reopened. **Stricter behavior**: the old `devhub_restart` and `devhub_start` now need `confirm: true` when they use `switch` to change worktree, and return an error without it.

- **MCP matches the CLI and is grouped by category**: the 9 tools used to cover only common operations; now 13 grouped tools (`devhub_ops`, `devhub_observe`, `devhub_service` and so on, with sub-operations chosen by `action`) cover everything the CLI can do. Operations that need confirmation (deleting services and stacks, `proxy renew`, `tls apply`, `machine stop`, `switch`, `server restart` and so on) must carry `confirm: true`. Deliberately not offered: writing tokens, `logs --follow` (poll with `since` instead) and `service show --reveal`. The old 9 tool names and parameters keep working. Docs and the skill advise: use MCP first when the client has it, CLI as a fallback, and do not mix both in one agent. ([`90dc672`](https://github.com/vantist/DevHub/commit/90dc672))
- **Fixed: "Send test notification" did nothing and said nothing**: it now rechecks permission when you press it and explains the result in the panel (blocked, insecure origin, refused by the browser, browser did not report it as shown); cases the browser cannot detect, such as macOS notifications turned off or Focus mode, come with a checklist. ([`90dc672`](https://github.com/vantist/DevHub/commit/90dc672))

## 0.5.0 — 2026-11-28

**Upgrade notes**: updating **requires restarting the devhub server** (managed services are unaffected). The config and state files are converted automatically at startup (backed up first as `<file>.bak-<time>`).

- **Updates no longer need a restart; only core changes do**: the admin UI is served straight from the newest installed version, so after a plugin update the page shows "UI updated" and a refresh applies it; only core changes require restarting the devhub server, and a restart never stops managed services (same pids, connections stay up). Update notices now say separately "no restart needed", "restart required" and "UI updated". **This update requires a restart.** ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **Config and state files have a format version and old formats convert automatically**: an old format is backed up and then converted when loaded; a format newer than the running version is refused with an upgrade hint. Update notices say "config will be converted at startup". **This update converts config and state files** (after a backup). ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **Admin API protocol version**: when a new CLI meets an old server that lacks an API, it tells you to run `devhub server restart`; an old CLI keeps working with a new server. ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **The homepage and docs are in Traditional Chinese and English**: a new English homepage at `/en/`, plus `README.en.md` and `docs/en/`, a language switch in the header, and a [glossary](docs/en/glossary.md) that fixes the translations. ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **Admin API token (optional)**: `devhub server token on|off|regenerate|url`, off by default and behaving as before; once on, the CLI, MCP and plugin send the token automatically and the web page signs in once with `?token=`. ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **The admin UI on the proxy domain can be turned off**: `server.adminViaProxy` defaults to `true`; set to `false` (`devhub server proxy-admin off` or the settings panel checkbox), `/devhub/` on the proxy domain returns 404 and the admin UI is available only at `http://127.0.0.1:4999`. ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **env values are masked by default**: the admin UI and `devhub service show` show the values of `env`, `environment` and `build.args` as `***`; add `--reveal` to see the real values; the edit form fetches the real values itself and never saves `***` back. ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **Security review fixes**: the admin UI gains protection against embedding and cross-site requests, Windows drive paths are blocked, config exports and environment snapshots mask credentials inside URLs, and state and log file permissions are tightened. Threat model: [development and maintenance](docs/en/development.md#security-model). ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))

## 0.4.0 — 2026-11-28

This version shipped on the same day as 0.3.3; for the MCP server, service dependencies and health checks, the local self-signed CA, new-version notices and plugin auto-update, see 0.3.3.

- **Advanced reverse proxy features**: subdomain routing, prefix rewriting, request and response header operations, Host and `X-Forwarded-*` options, upstream timeouts, browser-side HTTP/2 and an explanation page when the backend is not running; all editable in the admin UI. ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))
- **Containers can be built from a Containerfile/Dockerfile**: a new `build` field, rebuilds only when the context content changed, build output shown in the log panel, with timeout and cancel. ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))
- **Containers can have readiness checks, and you can inspect the environment**: containers accept `healthcheck`; process services accept `envFile` and `requires` (reads `.nvmrc`, `global.json`, `.tool-versions`, `mise.toml`, warnings only); `devhub env`, the UI environment snapshot and MCP `devhub_env` show the environment (sensitive values masked). ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))
- **A leaner service edit form**: only the required fields show by default, and optional fields are grouped by topic into expandable sections with the number of configured fields next to the title, opening automatically when they have values; what is saved is unchanged. ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))
- **Fixed conflict handling for "Restart all" after switching worktree**: when you pick a new worktree on a stack card and press "Restart all" or "Start the rest" while a member is used by another stack, the conflict panel now defaults to "Switch to the new worktree and restart", with "Keep the current worktree" as the secondary option; the project row's conflict panel does the same. ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))
- **Response header fields merged**: the old `rewriteHeaders` is folded into `responseHeaders` (a string, `null` or `[{from,to}]`); old config files keep working without edits, and the UI keeps only the new field when you save. ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))

## 0.3.3 — 2026-11-28

- **MCP server, plugin auto-update and new-version check**: `devhub mcp` lets agents query and operate services directly; `devhub plugin autoupdate`, `check` and `/devhub:update` manage plugin updates, and the SessionStart hook and admin UI header announce new versions (`DEVHUB_NO_UPDATE_CHECK=1` turns it off). ([`3edd410`](https://github.com/vantist/DevHub/commit/3edd410))
- **Service dependencies and health checks**: new `dependsOn` (`service_started`, `service_healthy`) and `healthcheck` (http, tcp, exec); stacks start in dependency order. ([`3edd410`](https://github.com/vantist/DevHub/commit/3edd410))
- **Local self-signed CA**: `tls.mode` gains `local-ca` (devhub's own CA, no domain or token needed) and `custom` (bring your own certificate), a three-way choice alongside Let's Encrypt. ([`3edd410`](https://github.com/vantist/DevHub/commit/3edd410))

## 0.3.2 — 2026-11-26

This is the first numbered version and covers every feature built before versions were labeled.

- **Local dev server launcher**: a service matrix, stack start and stop, switching between worktrees, the admin UI and a log viewer. ([`34a167e`](https://github.com/vantist/DevHub/commit/34a167e))
- **Built-in HTTPS reverse proxy**: works with Let's Encrypt (DNS-01 for Cloudflare and DuckDNS) and replaces Caddy. ([`34a167e`](https://github.com/vantist/DevHub/commit/34a167e))
- **Podman/Docker container services**: share start, stop, status and stack flows with process services. ([`f283336`](https://github.com/vantist/DevHub/commit/f283336))
- **`devhub` CLI and skill**: agents can restart and manage services; adds actor labels, an audit log and the claim mechanism. ([`ff9353d`](https://github.com/vantist/DevHub/commit/ff9353d))
- **Agent plugins**: Claude Code, Codex and Antigravity can install the skill, CLI and commands; a new `devhub server` command starts, stops and restarts the server from the plugin folder. ([`40d0bff`](https://github.com/vantist/DevHub/commit/40d0bff))
- **Native Windows support**: operating-system differences are handled in one place, with a Windows acceptance checklist. ([`a8ea282`](https://github.com/vantist/DevHub/commit/a8ea282))
- **Shared design system and homepage**: the admin UI and the homepage use the same design. ([`a8ea282`](https://github.com/vantist/DevHub/commit/a8ea282))
