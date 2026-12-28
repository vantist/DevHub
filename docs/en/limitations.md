---
title: "Limitations"
---

[← Back to README](../../README.en.md)｜[Docs index](README.md)｜[繁體中文](../limitations.md)

# Limitations

<dl class="limits">
<dt>Platforms</dt>
<dd>Runs on macOS, Linux and Windows. Windows has no SIGTERM, so console services without a window cannot stop gracefully; devhub always ends the process tree with <code>taskkill /T /F</code>, and it still needs full verification on real Windows. On Windows, IIS/HTTP.sys may occupy 443/80; devhub explains why but never stops IIS automatically.</dd>
<dt>Worktrees</dt>
<dd>Worktrees always come from <code>git worktree list</code>; Orca only adds names, and devhub works fully without it. devhub knows only the repos it has seen: <code>repos</code> in the config, repos an agent has called devhub from (discovered automatically, kept in devhub’s state), worktrees a service has used, and Orca’s projects. Add any other repo from “Repo list” in the admin UI or with <code>devhub repo add</code>. The git source has no Orca “archive”; a worktree disappears only after <code>git worktree prune</code>.</dd>
<dt>Dependencies and health checks</dt>
<dd>Dependency conditions are only <code>service_started</code> and <code>service_healthy</code>; <code>service_completed_successfully</code> is not supported yet. Health checks probe only when someone queries the state (UI open, or a CLI/API call), and unhealthy is display-only, with no automatic restart (<code>restart</code> policy).</dd>
<dt>Tool versions</dt>
<dd>The reproducible environment covers only <code>envFile</code> and tool version <em>checks</em>: it doesn’t install, switch versions or pin the toolchain (use devenv, mise or asdf for that). Versions come from the <code>PATH</code> at devhub startup, so restart devhub after switching; <code>envFile</code> does no variable expansion and supports process services only; auto-detected version files only warn, and <code>global.json</code>’s rollForward is approximated as “same major, not lower”.</dd>
<dt>MCP</dt>
<dd>The MCP server is 17 grouped tools (services, stacks, config, proxy, TLS and more are covered); it deliberately omits writing tokens, <code>logs --follow</code> and <code>service show --reveal</code> (MCP always masks secrets), and operations that need your consent require <code>confirm</code>. The Claude Code, Codex and Antigravity plugins all register it automatically; only Codex versions before about 0.147.0 need a manual config entry.</dd>
<dt>AI suggestions</dt>
<dd>Codex runs with <code>--ignore-user-config</code> and skips <code>config.toml</code> (model, provider and the rest use Codex defaults). Antigravity runs with a temporary config directory and skips your <code>settings.json</code>, <code>mcp_config.json</code> and plugins (the model is the Antigravity default); this relies on Antigravity's undocumented <code>--gemini_dir</code> flag, which detection tests for real, so a future version without it is marked "cannot isolate MCP" and refused. Secret masking in logs only catches common patterns.</dd>
<dt>Browser notifications</dt>
<dd>Browser notifications work only while the admin UI tab is open (no service worker or server push). Background tabs get their timers throttled by the browser (Chrome drops to once a minute after about 5 minutes), so notifications can be delayed by up to a minute; https or localhost is required.</dd>
<dt>Management API</dt>
<dd>The management API has no token by default. Its protection is binding to 127.0.0.1 only, Host/Origin/<code>Sec-Fetch-Site</code> checks, a custom header and CSP, which block other websites in the browser. Other processes or users on the same machine, and other dev sites that share the proxy domain’s origin, can still call it; to block them, enable <code>server.requireToken</code> (a single fixed token, with no accounts, roles or expiry) and turn off <code>server.adminViaProxy</code>. Both are off by default, so the defaults aren’t recommended on shared hosts. The token’s cookie is scoped to the host name regardless of port.</dd>
<dt>Secret masking</dt>
<dd>The env values of service configs are masked by default in the API and the CLI (judged by field names and the credentials inside URLs, so a value whose name doesn’t look secret isn’t masked), but <code>--reveal</code> has no extra authorization: anyone who can call the API can get the originals.</dd>
<dt>Updates</dt>
<dd>The new-version notice only compares the version number and core version on the remote <code>main</code> and never updates or restarts automatically; an update that changes the core still needs the devhub server restarted, during which the proxy and admin UI are unreachable for a few seconds (managed services are unaffected), and adopting managed processes on restart has not been verified on a real Windows machine yet. A single failure while offline is not shown; only 3 failures in a row are flagged in the header.</dd>
<dt>Container builds</dt>
<dd>Container builds support only <code>context</code>, <code>file</code>, <code>args</code> and <code>target</code>: no secrets, ssh or multi-platform. Changes are detected by content hash; if the context is too large (over 20,000 files or 1 GB), add a <code>.dockerignore</code> first. The engine is picked from the config only (podman or Docker) with no automatic fallback, and images devhub builds are not cleaned up automatically.</dd>
<dt>Proxy</dt>
<dd>The proxy is deliberately small: HTTP/2 on the browser side, always HTTP/1.1 to the backend, no HTTP/3; no multiple upstreams per route (load balancing), compression or caching, and WebSocket over HTTP/2 is not forwarded (it uses HTTP/1.1).</dd>
<dt>Subdomains</dt>
<dd>Subdomain routes need a certificate that covers <code>*.hostname</code>: the local CA includes it, but in Let's Encrypt mode devhub only requests a certificate for the single host name, with no wildcard. To use subdomains, switch to the local CA or bring your own wildcard certificate.</dd>
<dt>Local CA</dt>
<dd>The local CA issues only for a single <code>proxy.host</code> and its subdomains. You install trust for the root CA yourself (devhub only prints the commands and never elevates privileges), and there is no revocation or rotation. Let's Encrypt mode supports only Cloudflare and DuckDNS.</dd>
<dt>Workspace locks are not access control</dt>
<dd>they are just <code>git worktree lock</code>. They do not stop <code>rm -rf</code> or <code>git worktree remove -f -f</code>, and anyone can run <code>git worktree unlock</code>. The hardcoded path scan is text matching over service settings and the scripts they call directly.</dd>
</dl>
