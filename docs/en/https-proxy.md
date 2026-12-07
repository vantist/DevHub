---
title: "HTTPS reverse proxy"
---

[← Back to README](../../README.en.md)｜[Docs index](README.md)｜[繁體中文](../https-proxy.md)

# HTTPS reverse proxy

Contents: [Overview](#overview)・[Cloudflare](#cloudflare)・[DuckDNS](#duckdns)・[Local CA (without Let's Encrypt)](#local-ca-without-lets-encrypt)・[Your own certificate](#your-own-certificate)・[Advanced routing](#advanced-routing)・[Settings panel](#settings-panel)・[Corporate proxy](#corporate-proxy)・[Migrating from an existing reverse proxy](#migrating-from-an-existing-reverse-proxy)・[Troubleshooting](#troubleshooting)・[Limitations](#limitations)

## Overview

One process listens on 443／80 and forwards requests to each service by path prefix (or subdomain). HTTP/2 is supported on the browser side, and Let's Encrypt certificates (DNS-01) are issued and renewed automatically, so you don't need to install Caddy or nginx. For a service's path, port and `stripPrefix` see [configuration.md](configuration.md); for the operating-system differences in binding 443／80 see [getting-started.md](getting-started.md#binding-443-and-80).

There are three certificate modes, chosen with `tls.mode` (unset = `letsencrypt`, so old configs need no change):

| `tls.mode` | Certificate source | Needs |
|---|---|---|
| `letsencrypt` (default) | Let's Encrypt, DNS-01 validation, issued and renewed automatically | A domain plus a DNS provider token: **Cloudflare** (the domain is hosted on Cloudflare) or **DuckDNS** (a free `<name>.duckdns.org`) |
| `local-ca` | devhub generates its own root CA and issues the server certificate, re-signing automatically before expiry | No domain or token; you trust the root CA once on your machine (fallback, see the recommended order below) |
| `custom` | Your own certificate and private key files | Two PEM files; devhub doesn't renew, just replace the files |

### Recommended order

| Order | Situation | Mode |
|---|---|---|
| 1 | You have no domain | [DuckDNS](#duckdns) (free; leave `tls.mode` as `letsencrypt`) |
| 2 | You have your own domain | [Cloudflare](#cloudflare) (leave `tls.mode` as `letsencrypt`) |
| 3 | Offline, or your company network blocks outbound access | [Local CA](#local-ca-without-lets-encrypt) (fallback) |

DuckDNS and Cloudflare certificates are publicly trusted, so browsers, Firefox and Node.js need no extra trust setup, and macOS and Windows never need sudo. `local-ca` needs you to install the root CA trust once per machine (some platforms need sudo, and Firefox needs a separate import), so it comes last.

| | DuckDNS | Cloudflare | `local-ca` |
|---|---|---|---|
| Needs sudo | No | No | Depends on the platform: macOS system keychain and Linux do; Windows (current user) doesn't |
| Needs outbound network | For issuance and renewal | For issuance and renewal | No |
| Needs a token | Yes (DuckDNS) | Yes (Cloudflare API token) | No |
| Needs your own domain | No | Yes | No |
| May need `/etc/hosts` | Possibly: a public domain resolving to `127.0.0.1` may be blocked by DNS rebinding protection, see [troubleshooting.md](troubleshooting.md) | Same | No: with `dev.localhost` browsers always resolve to the local machine |
| Certificate in public CT logs | Yes (the host name becomes publicly searchable) | Yes | No |
| Needs root CA trust installed | No | No | Yes (Firefox imports it separately) |

**sudo for 443／80 is unrelated to the certificate mode**: this table is only about certificates. On Linux an ordinary user can't bind ports below 1024, whichever mode you use: either run `setcap` once (grants only that node), or set `DEVHUB_HTTPS_PORT` to a high port (the URL then needs the port, for example `https://dev.example.com:8443/<path>`). macOS and Windows need no sudo. See [getting-started.md](getting-started.md#binding-443-and-80).

Without `proxy.host` the proxy is off and everything else works as usual; the management UI stays available at `http://127.0.0.1:4999`.

At boot the proxy starts before the management API, so a proxy failure doesn't affect `127.0.0.1:4999`.

## Cloudflare

For new members with no existing setup.

1. **Bring a domain**: have a domain or subdomain such as `dev.example.com` with DNS hosted on Cloudflare.
2. **Point DNS to this machine**: add an A record `dev.example.com` → `127.0.0.1` (turn off the Cloudflare proxy, the grey cloud). This makes the browser connect to your own machine.
3. **Create a Cloudflare API token**: in the Cloudflare dashboard go to My Profile → API Tokens → Create Token → Create Custom Token, with the permissions:
   - Zone → Zone → Read
   - Zone → DNS → Edit

   Limit Zone Resources to the zone holding that domain. Copy the token after creating it (it is shown only once).

   > The token is your own secret: enter it in the management UI's "Settings" (see the settings panel section below), or create the env file yourself in a terminal in the next step. Don't paste it to an agent; an agent won't ask you for it.
4. **Create cf.env**:

   ```sh
   mkdir -p ~/.config/devhub
   printf 'CLOUDFLARE_API_TOKEN=<your-token>\n' > ~/.config/devhub/cf.env
   chmod 600 ~/.config/devhub/cf.env
   ```

   The format is a single line `CLOUDFLARE_API_TOKEN=<token>`. Keep the file at permission 600 and never put it in any repo. You can also set the environment variable `CLOUDFLARE_API_TOKEN` instead.
5. **Set proxy.host**: in `services.json` put `"proxy": { "host": "dev.example.com", … }` and restart devhub. The first start requests a certificate automatically, which takes some tens of seconds (the header's Proxy row shows progress).
6. After that, reach each service at `https://dev.example.com/<path>`.
7. If the browser can't open it (the domain resolving to 127.0.0.1 is blocked by DNS rebinding protection), add a line `127.0.0.1 dev.example.com` to the hosts file (`/etc/hosts` on macOS／Linux, `C:\Windows\System32\drivers\etc\hosts` on Windows), see [troubleshooting.md](troubleshooting.md). devhub does not update Cloudflare A records: add an A record for `dev.example.com` pointing to `127.0.0.1` yourself under Cloudflare DNS → Records (Proxy status: DNS only).

**Certificates and renewal**: the certificate and the ACME account key are stored in `certDir` (default `~/.config/devhub/certs/`, directory 700, key 600). At startup an existing certificate is reused if it has more than 30 days left; while devhub runs it checks every 12 hours and renews automatically near expiry, hot-reloading without a restart. The header's Proxy row shows the expiry date and offers manual renewal (two-step confirmation). Let's Encrypt rate-limits the same domain (5 duplicate certificates per week), so renew manually sparingly. The token is read only at issuance time and is never logged, displayed or written to other files.

## DuckDNS

Without a domain of your own, you can use a free [DuckDNS](https://www.duckdns.org) subdomain such as `<name>.duckdns.org`, with a name of your choosing.

**No inbound access from the internet is needed**: DuckDNS's A record points to `127.0.0.1`, so the browser only ever connects to your own machine; this machine just needs to be able to **reach out** to `duckdns.org` and Let's Encrypt. After you get a certificate you can work offline for 90 days, but renewal (checked every 12 hours starting 30 days before expiry) needs outbound access.

1. **Sign up and create a subdomain**: go to <https://www.duckdns.org>, sign in with a GitHub, Google or similar account, enter the name you want (such as `<name>`) in the domains field and press add domain.
2. **Set the IP to 127.0.0.1**: you don't have to. By default (`tls.duckdnsSetIp`, treated as `true` when absent) devhub sets the A record automatically when testing the connection and requesting a certificate, if it isn't `127.0.0.1`, and waits for it to take effect. Turn it off in the advanced section only if you use this subdomain for something else; when it is off devhub **will not update your DNS records**, so enter `127.0.0.1` in current ip on that domain's row and press update ip yourself.
3. **Get the token and create the env file**: the token is at the top of the DuckDNS home page.

   ```sh
   mkdir -p ~/.config/devhub
   printf 'DUCKDNS_TOKEN=<your-token>\n' > ~/.config/devhub/duckdns.env
   chmod 600 ~/.config/devhub/duckdns.env
   ```

   Don't put the file in any repo. You can also set the environment variable `DUCKDNS_TOKEN` (it takes precedence over the file).
4. **Set `tls.dnsProvider`**: in `services.json`:

   ```json
   "proxy": { "host": "<name>.duckdns.org", "rules": [] },
   "tls": { "dnsProvider": "duckdns" }
   ```

   `proxy.host` must be a single-level `<name>.duckdns.org`, otherwise the Proxy pill's popover shows why. `tls.duckdnsEnvFile` changes the env file location, and `tls.duckdnsSetIp` (on by default; sets the A record automatically) is described above.
5. **First start**: `node devhub.mjs`. devhub sets DuckDNS's TXT record and notifies Let's Encrypt to validate only once public DNS (1.1.1.1, 8.8.8.8) can see it, usually within some tens of seconds; it waits up to about 3 minutes, and on timeout the Proxy row shows an error. When done, reach services at `https://<name>.duckdns.org/<path>`. If it won't open, see the hosts file entry in [troubleshooting.md](troubleshooting.md).

**Limitations and security**: DuckDNS allows only one TXT record per domain, so don't have two devhub instances requesting certificates for the same domain at once. The token is read only at issuance and renewal, and logs, the UI, error messages and request URLs (as recorded in the proxy log) always mask it as `token=***`.

## Local CA (without Let's Encrypt)

The fallback when you are offline or your company network blocks outbound access. With `tls.mode` set to `local-ca`, devhub generates its own root CA on first start and uses it to issue the server certificate for `proxy.host`. **No domain, no DNS token and no outbound connection are needed**; the approach is the same as [mkcert](https://github.com/FiloSottile/mkcert) and Caddy's internal issuer.

```json
"proxy": { "host": "dev.localhost" },
"tls": { "mode": "local-ca" }
```

1. **Choose a host name**: `dev.localhost` (or any `*.localhost`) is the least effort, since browsers always resolve it to the local machine per RFC 6761 and you don't need to edit hosts; you can also use your own domain (such as `devhub.test` or `dev.corp.example`) as long as DNS or `/etc/hosts` points it to `127.0.0.1`.
2. **Start devhub**: it creates `rootCA.pem` (the root certificate, 10 years) and `rootCA-key.pem` (the private key, permission 600, directory 700) in `~/.config/devhub/ca/` (`%APPDATA%\devhub\ca\` on Windows), and the server certificate goes in `certs/local-ca/`.
3. **Install trust** (once):

   ```sh
   devhub ca path     # prints the path of rootCA.pem
   devhub ca trust    # prints the install commands for each platform
   ```

   The commands are only printed, and **you run them yourself**: devhub never elevates privileges or changes the system trust on its own. macOS uses `security add-trusted-cert` (the System keychain needs sudo, the login keychain doesn't); Linux uses `update-ca-certificates`／`update-ca-trust` (needs sudo) or `certutil` to write to Chrome／Firefox's NSS database; Windows uses `certutil -addstore` (no administrator needed for the current user). Node.js programs don't read the system trust, so also set `NODE_EXTRA_CA_CERTS=<path of rootCA.pem>`. Choosing "Local CA" in the Settings panel also shows the same path, fingerprint and commands.
4. Open `https://dev.localhost/<path>`.

![Settings panel: local CA](../images/en/tls-local-ca.png)

- **Certificate details**: ECDSA P-256; the server certificate is valid for 365 days and covers `proxy.host`, `*.<host>`, `localhost`, `*.localhost`, `127.0.0.1` and `::1`, plus every domain in `proxy.domains` and its `*.<domain>`; it is re-signed and hot-reloaded 30 days before expiry (with the same 12-hour check as Let's Encrypt). When the root CA or the host name changes, the old server certificate is detected and re-signed.
- **The root CA private key is the trust anchor**: whoever gets `rootCA-key.pem` can issue a certificate for any website that your machine will trust. It exists only in the CA directory and never appears in logs, the management API, CLI output or a repo; don't copy it to another machine, put it in a synced folder or back it up to the cloud. devhub sets no Name Constraints, so install the trust only on your own development machine and don't hand it out to colleagues.
- **Incomplete or expired CA files**: when only one file remains, the certificate and private key don't match, or the root CA has expired, devhub refuses to start the proxy and explains why; it doesn't recreate them automatically (that would invalidate trust you already installed). To recreate, delete the two files in `ca/` first, then install trust again.
- **Switching back to Let's Encrypt**: the panel or `devhub tls apply --yes --set mode=letsencrypt --reissue` requests again using the existing settings (rate-limited, needs a second confirmation); switching to `local-ca` needs none, since nothing is requested externally.
- The root CA is not removed from the system trust automatically: when you no longer need it, clear it with the removal commands listed by `devhub ca trust`.

## Your own certificate

If you already have a certificate signed by an internal company CA, or files you generated with mkcert／openssl:

```json
"proxy": { "host": "dev.corp.example" },
"tls": { "mode": "custom", "certFile": "~/certs/dev.crt", "keyFile": "~/certs/dev.key" }
```

- Both files must be PEM, and the private key must be unencrypted. They are reread at startup and every 12 hours: the private key must match the certificate, it must not be expired and it must cover `proxy.host` (SAN); if any of these fails, the Proxy row shows the reason. When it doesn't cover one of the [extra domains](#extra-domains), only that domain is marked as not covered. **devhub doesn't renew**: after you replace the files, it hot-reloads automatically within 12 hours, or press manual renewal to reread immediately.
- Paths are accepted only under the home directory. "Test connection" in the Settings panel runs the same checks.
- Trust for the certificate is decided by the CA that issued it; if it is a self-signed CA, you still have to install trust on the machine (`devhub ca trust` handles only the root CA devhub generates itself).

## Advanced routing

All of this is optional and set on the service; a service without these settings behaves exactly as before. For the list of fields see [configuration.md](configuration.md#field-reference); in the UI it is the "Advanced routing" section of the service editor (collapsed by default, opened automatically when something is set).

```json
"shopApi": { "path": "/shop-api", "port": 5001, "stripPrefix": true },
"docs":    { "host": "docs", "path": "/", "port": 5002 },
"legacy":  { "path": "/old", "port": 5003, "rewritePrefix": "/v2", "timeout": 30,
             "requestHeaders": { "X-Env": "dev", "Cookie": null }, "responseHeaders": { "X-Frame-Options": null } }
```

![Advanced routing fields when editing a service](../images/en/route-options.png)

- **Subdomain (`host`)**: `"host": "docs"` expands to `docs.<proxy.host>`, and you can also write the full name. It coexists with path prefixes: `path: "/"` means all paths under that host name, or you can write just a prefix such as `/docs`. A service with `host` takes effect only on that host name and takes priority; a service without `host` applies to all host names (as before), except [extra domains](#extra-domains). The same `path` can be reused under different `host` values. To give an unrelated domain its own certificate and isolate it from other services, see [Extra domains](#extra-domains); to route by port, see [Extra listeners](#extra-listeners); for a backend bound only to `[::1]`, see [Upstream address](#upstream-address).
  - **The certificate must cover the subdomain**: `local-ca` already includes `*.<proxy.host>` and needs nothing; `custom` needs your own certificate with a wildcard (`*.<host>`) or each subdomain; **in `letsencrypt` mode devhub requests only the single name `proxy.host`, with no wildcard, so subdomains give certificate errors**; use `local-ca` instead. Requesting wildcard certificates is deliberately not built in, since DuckDNS allows only one TXT record per domain, so validating `host` and `*.host` together would fail, and behavior other than Cloudflare's can't be guaranteed.
  - The subdomain must resolve to `127.0.0.1`: `*.localhost` always resolves locally in browsers; a custom domain needs a DNS wildcard or one `/etc/hosts` line each.
- **Path**: `stripPrefix: true` removes `path` before forwarding; `rewritePrefix: "/v2"` replaces `path` with `/v2` (`/shop/x` → `/v2/x`); choose one of the two. With either one set, a browser opening `/shop` without the trailing slash (GET／HEAD with `Accept` containing `text/html`) gets a 302 to `/shop/` (query kept, not cached), so the page's relative assets stay under the prefix instead of hitting the domain root and returning 404; API calls, curl and POST are forwarded as before. A matching `proxy.rules` entry takes precedence.
- **Headers**: `requestHeaders` and `responseHeaders` are `{name: value}`, and a value of `null` removes the header (names are case-insensitive). A `responseHeaders` value can also be `[{from, to}]` = replace a substring inside the existing header value (skipped when the header is absent, for example `"Content-Security-Policy": [{ "from": "frame-src 'self'", "to": "frame-src 'self' https://x" }]`). The old `rewriteHeaders` field is still readable and is merged into `responseHeaders` automatically (for the same header, `responseHeaders` wins). Request headers are applied after X-Forwarded-*, so they can override those too.
- **Host and X-Forwarded-\***: by default the browser's `Host` is preserved and `X-Forwarded-For／Proto／Host` are overwritten (values sent by the client aren't trusted). `changeOrigin: true` changes the upstream `Host` to `127.0.0.1:<port>` (the original Host remains in `X-Forwarded-Host`); `xForwarded: false` sends no `X-Forwarded-*` at all.
- **Timeout**: `timeout: 30` (seconds) = if the upstream sends no data for 30 seconds in a row, respond 504 and abort. It is an idle timeout, so a stream that keeps delivering data is unaffected; but SSE without a heartbeat for longer than that is cut. It doesn't apply to WebSocket. Without it there is no timeout.
- **WebSocket and SSE**: WebSocket upgrades are forwarded as they are (HMR works, and path rewriting and header settings apply as well), while SSE and other streaming responses arrive chunk by chunk without buffering.
- **HTTP/2**: the same 443 negotiates by ALPN; browsers use `h2`, WebSocket uses HTTP/1.1, and the backend is always HTTP/1.1. You can verify with `curl --http2`.
- **No matching service (404)**: browsers (`Accept` includes `text/html`) see an explanation page that lists the service paths configured now with their state (clickable), a button to open the admin UI and how to add a service. It lists only paths, service names and states, never ports or settings, and a service that declares `host` is listed only on that hostname. When `server.adminViaProxy` is off (`/devhub/` returns 404) it shows the local address `http://127.0.0.1:4999` instead. Other clients (APIs, curl) still get the plain-text `<host> dev proxy: no route` and a 404. **The root path `/`**: when you assign `/` to a service, that service always answers `/` and this page never appears. When no service holds `/`, opening the domain's home page (`https://<proxy.host>/`) in a browser redirects (302) to the admin UI at `/devhub/` (`server.adminViaProxy` is on by default). When it is off, the page explains that the admin UI lives at `/devhub/`, that you first tick “Allow opening the admin UI through the proxy host (/devhub/)” under Settings (or run `devhub server proxy-admin on`), and that `http://127.0.0.1:4999` works meanwhile. The redirect is a 302 and not cached, so giving `/` to a service later takes effect at once; curl and other non-browser requests, and paths other than `/`, are not redirected.

![Explanation page when no service matches](../images/en/no-route.png)

- **Backend not running**: browsers see an explanation page listing the service name, the state devhub sees (not started／starting／building／stopping) and an "Open devhub to start the service" button; other clients (API, curl) still get the plain-text 502, and a timeout is 504.
- **Start and come back**: the button opens the admin UI, which asks right away "Start <service> with this worktree?" (the currently selected worktree is preselected, and you can pick another). Confirm, and it starts the service and takes you back to the original URL, path and query string included. Cancelling the question and starting the service by hand on its row works too: you are taken back once it starts, and "Stay here" cancels that. With `server.adminViaProxy` off, the button opens `http://127.0.0.1:4999` on this machine instead.
- **Automatic checking**: when a GET request hits an unreachable backend, the page checks the service by itself, shows progress, and opens the service as soon as it responds; if the start fails it shows the reason with a "View log" link and stops (the detailed reason only goes to a browser on this machine). The checks carry `X-Devhub-Probe: 1` and are answered by the proxy itself, never forwarded to the backend; the interval grows from 1 to 10 seconds, is 30 seconds in background tabs, and checking stops after 15 minutes. Timeout (504) pages and non-GET requests don't check.
- **Security**: confirming and starting happen in the admin UI; the page never calls the admin API, and the admin API's Host／Origin／Sec-Fetch-Site checks, `server.adminViaProxy` and the token are unchanged. The page's CSP allows only the inline checking script (pinned by hash), connecting back to the same origin. The return URL must be https on the proxy domain, one of its subdomains, a service's declared `host`, an [extra domain](#extra-domains) or the port of an [extra listener](#extra-listeners).
- **Page language and style**: the pages follow the browser's `Accept-Language` in Traditional Chinese, English, Japanese or Korean (any Chinese maps to Traditional Chinese, anything else to English); they match the admin UI's look and are self-contained (no external resources; only the backend-not-responding page carries the inline checking script).

![Explanation page when the backend isn't running](../images/en/proxy-error.png)

![The start question after coming from the explanation page](../images/en/proxy-launch.png)

The `proxy` rules in `proxy.rules` also accept `rewritePrefix`, `requestHeaders`, `responseHeaders`, `changeOrigin`, `xForwarded` and `timeout`.

**Trade-offs**: modeled on local-development usage of Caddy, Traefik, portless and nginx, devhub includes only the subset that takes a line or two of config and has clear value for local development (subdomains, rewriting, headers, timeouts, HTTP/2, the error page). **Not done**: multiple upstreams per route／load balancing (to alternate between worktrees, just give each service its own path or subdomain), HTTP/3, compression, caching, backend TLS, regular-expression rewriting and retries.

### Extra domains

`proxy.domains` lists domains besides `proxy.host`, each with its own certificate (picked by SNI). Use it to reproduce the production setup where each FQDN is isolated, for example an artifact share shell and the artifact content on different domains, without running a second reverse proxy.

```json
"proxy": { "host": "dev.example.com", "domains": ["share.example.dev"] },
"services": { "artifactShell": { "host": "share.example.dev", "path": "/", "port": 5100 } }
```

- **Only services that declare it**: on an extra domain only services whose `host` is that domain match; services without `host` never show up there (the main domain stays open to them as before). The admin UI `/devhub/`, the `/` redirect to it and `proxy.rules` apply only on the main domain; when nothing matches on an extra domain, the 404 help page lists only that domain's services.
- **Validation**: it can't be `proxy.host` itself or one of its subdomains (such as `api.<proxy.host>`; put those in the service's `host` instead), can't repeat, and IP addresses aren't accepted; in DuckDNS mode every domain must be `<name>.duckdns.org`. The error says which entry is wrong.
- **Certificates**:

  | `tls.mode` | What happens |
  |---|---|
  | `letsencrypt` | One certificate per domain, stored in `certDir/<domain>/` (the main domain's location is unchanged). Adding requests only the newly added domains, one after another, and needs a second confirmation (`--reissue` in the CLI); renewal checks each one. A failing domain (for example the DNS token has no permission for its zone) doesn't affect the main domain or the others: the config is still written, the Proxy status shows the reason, and you can retry it alone later (manual renewal) |
  | `local-ca` | The server certificate is re-signed with each domain and `*.<domain>` added to the SAN and hot-reloaded, with no confirmation |
  | `custom` | Your certificate is kept; a domain it doesn't cover is marked as not covered in the Proxy status, and the other domains work |

- **Removing**: once removed from the list, the domain's certificate and routes are no longer served; the certificate files in `certDir` are kept and reused if you add it back.
- **DNS**: every domain must resolve to `127.0.0.1`. With DuckDNS and "set the A record to 127.0.0.1 automatically" on, requesting the certificate sets it too; with Cloudflare add the A record yourself (DNS only), or use the hosts file.
- **How to set it**: "Other domains" under the host name in the Settings panel (opened automatically when it has entries; add and remove one at a time); in the CLI `devhub tls apply --yes --set 'domains=["share.example.dev"]'` (`[]` clears it); in MCP `devhub_tls apply`. All three use the same validation.
- **Backward compatible**: a service whose `host` is a full domain not in `proxy.domains` keeps working as before (main certificate, not isolated), and the service editor hints that you should add it to Other domains to give it its own certificate and isolation. Without `proxy.domains`, or with `[]`, nothing changes.

### Extra listeners

When a service sets `listen`, devhub opens an extra HTTPS listener on `127.0.0.1:<listen>`, and the service is served only on that port, not on the main listener (443). Use it to reproduce "same domain, routed by port", for example `https://dev.example.com:8444`.

```json
"services": {
  "artifactShell":   { "path": "/", "port": 5100, "listen": 8444 },
  "artifactContent": { "path": "/", "port": 5200, "listen": 8445 }
}
```

- Services with the same `listen` share one listener and are split by `path`; a service with `listen` may use a bare `/` as `path`. Paths conflict only when `listen`, `host` and `path` are all the same.
- It always binds `127.0.0.1` (on every platform), leaving the same port on `[::1]` to the backend.
- The value must be 1024–65535 and can't be one of devhub's own ports (the admin port 4999, `DEVHUB_HTTPS_PORT`, `DEVHUB_HTTP_PORT`).
- **The app picks its mode from the port in `Host`** (the browser opens `:8444` and the app listens on 8444 itself): use the same number for `listen` and `port`, bind the backend to `[::1]` and set `upstreamHost: "::1"`. devhub holds `127.0.0.1:8444`, so without `::1` it would forward to itself, and saving is rejected. The backend receives `Host: dev.example.com:8444`.

  ```json
  "services": { "artifactShell": { "path": "/", "port": 8444, "listen": 8444, "upstreamHost": "::1" } }
  ```

- Config changes take effect immediately with no restart: a new port opens, and a port closes once the last service using it is deleted.
- When another program holds a port, only that one is marked "Port in use" and the main listener and other listeners keep working; free it, then `devhub proxy rebind` (or "Rebind" in the Proxy popover) rebinds every listener.
- Extra listeners have no port-80 redirect; the admin UI, the `/` redirect and `proxy.rules` don't apply on them.
- In the UI it is "listen port" on the same row as `host` under "Advanced routing" in the service editor; in the CLI `devhub service update <service> --set listen=8444`.

### Upstream address

`upstreamHost` decides which local address the proxy forwards to: `127.0.0.1` (default), `::1` or `localhost`. Anything else is rejected, so the proxy can't become a relay to other hosts. HTTP, WebSocket and the "backend not running" check all use it. When the backend binds only `[::1]` (for example an ASP.NET Core `applicationUrl` of `http://[::1]:5100`), forwarding to the default `127.0.0.1` shows "backend not running"; set `"::1"`. `devhub service suggest` fills it in when it reads such a `launchSettings.json`.

```json
"services": { "api": { "path": "/api", "port": 5100, "upstreamHost": "::1" } }
```

In the UI it is the "Upstream address" drop-down under "Advanced routing" in the service editor; in the CLI `devhub service update api --set upstreamHost=::1`. `proxy.rules` still forward to `127.0.0.1`.

### Proxy status

The Proxy popover in the header has two parts: "Certificates", one row per domain (expiry date or the error), and "Listeners", one status dot per port (the `443/80` main listener and each `listen`, with the reason when a port is in use or fails). `devhub proxy status` and MCP `devhub_proxy status` return the same `certs` and `listeners`.

![Certificates and listeners in the Proxy popover](../images/en/proxy-status.png)

### Forward-only routes

Use `kind: "route"` for an upstream already running outside devhub. Set `port` and `path`, or combine a hostname with `path: "/"` to forward the entire domain. The proxy preserves the original Host by default. Status checks TCP reachability. Stack starts skip these routes.

```json
{
  "proxy": {
    "host": "dev.example.dev",
    "domains": ["share.example.dev", "content.example.dev"]
  },
  "services": {
    "share": { "kind": "route", "host": "share.example.dev", "path": "/", "port": 443, "upstreamHost": "::1" },
    "content": { "kind": "route", "host": "content.example.dev", "path": "/", "port": 443, "upstreamHost": "::1" }
  }
}
```

Both routes forward HTTP to `[::1]:443`. If the upstream shares the main proxy port, that proxy listener uses IPv4 and leaves IPv6 available for the upstream. The domains must resolve to `127.0.0.1` for local requests. For process settings that depend on these URLs, see [configuration](configuration.md#reference-another-services-proxy-url).

## Settings panel

The "Settings" icon button at the right of the header opens a panel where you can adjust the certificate mode (Let's Encrypt／local CA／your own certificate), `proxy.host`, other domains (`proxy.domains`, see [Extra domains](#extra-domains)), `tls.dnsProvider`, each provider's env file path, the token, `tls.txtResolvers`, `tls.duckdnsSetIp` and the certificate directory without hand-editing `services.json`. The TXT resolvers, "set the A record to 127.0.0.1 automatically" (on by default) and the certificate directory are advanced options in an expandable section.

![Settings panel](../images/en/tls-panel.png)

Once the HTTPS proxy is set up and usable (listening, certificate valid), the admin UI opened from `http://127.0.0.1:4999` suggests “you can now open the admin UI at `https://<proxy.host>/devhub/`” with a button. If `server.adminViaProxy` is off, the suggestion first explains the trade-off (once allowed, anyone on this machine who knows the domain can manage devhub at that address; it still accepts local connections only and you can turn it off any time), and only “Allow and open” writes the setting. “No thanks” dismisses it and is remembered per browser (`localStorage`; a different domain asks again); it isn't shown when the certificate failed, the proxy is unhealthy, or you already opened the UI from the proxy domain.

![Suggestion when the proxy is ready](../images/en/proxy-note.png)

There are two separate switches at the top of the panel; ticking one writes the setting directly and it isn't part of the "Apply" flow: "Start devhub automatically when an agent session begins" (off by default, `server.autoStart`, see [agents.md](agents.md#starting-the-server-and-autostart)) and "Allow opening the admin UI through the proxy domain (/devhub/)" (on by default, `server.adminViaProxy`; when unticked, `/devhub/` on the proxy domain returns 404 and the admin UI is only at `http://127.0.0.1:4999`, see [development.md](development.md#disabling-the-proxy-entry-serveradminviaproxy)). When the management API has a token enabled, the panel also shows where the token file is.

- **The token is write-only**: leaving the input empty = no change; the screen shows only "set／not set" and the file path, and API responses, error messages and logs never contain the token. "Clear token" removes that line from the env file when you apply. Writes are atomic (temporary file → rename), the file is 600 and its directory 700, and other variables and comments in the file are preserved as they were. A same-named environment variable (`CLOUDFLARE_API_TOKEN`／`DUCKDNS_TOKEN`) still takes precedence over the file, and the panel marks it.
- **Path fields**: leaving the env file or certificate directory empty = the default path (shown under the field: `~/.config/devhub/…` on macOS／Linux, `%APPDATA%\devhub\…` on Windows). "Browse…" next to the env file, own-certificate file, private key file and certificate directory fields (the directory picks a folder, the rest pick files; labels say they are absolute paths) opens a native dialog on **the computer running devhub** (`osascript` on macOS, PowerShell on Windows, `zenity` or `kdialog` on Linux; a browser can't see the full path, so the server opens it). It returns only the path and never reads the file, and the path must still be under your home directory; with no desktop or none of those programs, the panel says so and asks you to type the path. The path under the token label, under the own-certificate and private key files, and under the certificate directory is a link that shows the file in Finder／Explorer (on Linux it opens the containing folder; if the file doesn't exist yet it opens the nearest existing directory); only the env files, own-certificate file, private key file and certificate directory in the current settings can be opened, never an arbitrary path. Both are UI-only (`POST /api/tls/pick-file`, `POST /api/tls/reveal`); the CLI gets paths from `devhub tls show` and sets them with `--set cfEnvFile=…`.
- **Where the certificates really are**: the panel shows the absolute path in use under the field. A newly created Windows config no longer hard-codes `~/.config/devhub/certs`; by default it sits in `%APPDATA%\devhub` next to the token file. **Existing configs are not changed**: a Windows user whose config already says `~/.config/devhub/certs` keeps the certificates in `C:\Users\<you>\.config\devhub\certs`, which the panel shows as it is; change the path yourself to unify them (the existing certificates are moved).
- **DuckDNS-only items**: "Set the A record to 127.0.0.1 automatically" (on by default) and "TXT resolvers" (DoH, UDP) sit in the advanced section "DuckDNS advanced: A record and TXT resolvers" and appear only when the DNS provider is duckdns; Cloudflare doesn't use them.
- **After you apply**: when a token is written or cleared successfully the input is emptied (never echoed), the label switches to "set" and the panel says the token was saved; if any step fails (path not writable, permissions, unreadable after writing) the panel shows an error with the file path, keeps the token you typed so you can retry, and never fails silently.
- **Test connection** (doesn't request a certificate): for Cloudflare it checks that the zone exists and DNS records are readable (when the zone returns permission information it also confirms DNS edit permission, otherwise it notes that this can't be confirmed without writing); DuckDNS has no read-only API, so it validates the token and subdomain by clearing that subdomain's TXT record with `clear=true` (normally empty). Then, if the A record isn't `127.0.0.1` and `tls.duckdnsSetIp` is not turned off (on by default), it sets it to `127.0.0.1` and waits for public DNS to pick it up (up to about 30 seconds). It also checks whether the host name resolves to `127.0.0.1`. When resolution fails it queries the A record over public DoH to tell the cause apart: public DNS has no A record or not `127.0.0.1` (DuckDNS is set automatically; when it is off, setting fails, or the provider is Cloudflare, the result says devhub will not (could not) update your DNS records and what you have to do yourself, and with it off there is a one-time "Set A record now" button, in the CLI `devhub tls test --set-ip --yes`); public DNS already says `127.0.0.1` but this machine can't resolve it, in which case it asks the local DNS directly: an answer with no records plus an SOA is negative caching (the name was queried before the A record was set; the result shows the minutes left and the flush command, and does not suggest hosts), and only a failure that persists and is not a cache (DNS rebinding protection) suggests editing the hosts file (Windows `C:\Windows\System32\drivers\etc\hosts`, needs Administrator; macOS／Linux `/etc/hosts`, needs sudo). The result is shown inside the panel.
- **Certificate mode**: choosing "Local CA" makes the panel show the root CA path, SHA-256 fingerprint and the trust commands for each platform (the current platform's expanded at the top); choosing "Your own certificate" shows the certificate and private key file fields; only "Let's Encrypt" has the DNS provider and token. After switching modes, applying re-issues／loads the certificate and hot-reloads it; only switching to Let's Encrypt needs a second confirmation.
- **Apply**: writes the token first, then `services.json` (atomically). **In Let's Encrypt mode a certificate is requested again only when the host name or DNS provider changes**, with a second confirmation in the page (also enforced on the server), because Let's Encrypt limits the number of requests; when the host name changes and that host already has a valid certificate, it is reused, and when only the provider changes a new request is forced to validate the new provider. On success the certificate is hot-reloaded without a restart; after a host name change, open the new URL (the panel shows it, and it must resolve to `127.0.0.1`). Other field changes don't request certificates, and changing the certificate directory moves the existing certificate and ACME account key to the new directory.
- **Rollback on failure**: if any step of certificate issuance or file writing fails, the env file is restored and the config isn't written; the old certificate and settings keep working and the panel shows the reason.
- **Security**: the new API (`/api/tls*`) uses the same Host／Origin／`X-Devhub` checks. Path fields accept only paths under the home directory and reject `..`, relative paths and the home directory itself; the env file can't sit directly in the home directory (its directory is set to 700). Fields locked by environment variables (`DEVHUB_CF_ENV`, `DEVHUB_DUCKDNS_ENV`, `DEVHUB_CERT_ROOT`, `DEVHUB_DNS_PROVIDER`) can't be changed by the panel.

**The token is your own secret, entered here**: an agent doesn't ask for it or handle it, and won't ask you to paste it into the conversation; when it's missing or wrong, the messages an agent or the CLI sees point back to this panel (`https://<proxy host>/devhub/` or `http://127.0.0.1:4999` → "Settings" at the top right). `devhub tls apply` also has `--token-stdin`／`--token-file`, an alternative for you to run in your own terminal; an agent won't run them for you.

## Corporate proxy

Outbound connections (Let's Encrypt, Cloudflare, DuckDNS) go through a corporate proxy according to environment variables:

```sh
HTTPS_PROXY=http://proxy.corp.example:8080 NO_PROXY=.corp.example node devhub.mjs
```

- `HTTPS_PROXY`, `HTTP_PROXY` and `NO_PROXY` are supported (either case); `localhost` and `127.0.0.1` always connect directly and are unaffected.
- It uses Node's built-in `http.setGlobalProxyFromEnv`, with no extra package. **The minimum is Node 22.21 (or 24.5)**; on an older version devhub prints a warning at startup and connects directly.
- The admin UI and traffic the reverse proxy forwards to local services are unaffected.
- DuckDNS's TXT propagation check uses both DNS-over-HTTPS (through fetch, so via the proxy) and UDP 53 against public resolvers, and passes when either finds it, so it also works when the corporate network blocks UDP 53.

## Migrating from an existing reverse proxy

Rewrite each `reverse_proxy` route as a service:

1. Path match `/foo` and `/foo/*` → `path: "/foo"`.
2. Forward target `127.0.0.1:5001` → `port: 5001`.
3. If the prefix is stripped before forwarding (Caddy's `uri strip_prefix`, nginx's trailing slash on `proxy_pass`) → `stripPrefix: true`, otherwise `false`.
4. Routes that only return fixed content or redirect → `respond`／`redirect` in `proxy.rules`; paths that are only forwarded and don't belong to a service (such as HMR) → a `proxy` rule, see [configuration.md](configuration.md#proxyrules).
5. Replacing, adding or removing response headers (Caddy's `header_down`) → `responseHeaders`; request headers (`header_up`) → `requestHeaders`; splitting by host name (`@api host api.example.com`) → `host`, see [Advanced routing](#advanced-routing).

Both before and after migrating, make sure the old reverse proxy process has really exited, otherwise 443／80 stays occupied (see [troubleshooting.md](troubleshooting.md)).

## Troubleshooting

Symptoms such as certificates, binding 443／80, DNS rebinding (`/etc/hosts`), corporate networks and DuckDNS propagation timeouts are collected in [troubleshooting.md](troubleshooting.md).

## Limitations

- DNS providers supported in Let's Encrypt mode: Cloudflare and DuckDNS (DNS-01). Other providers must be added to `src/server/dnsproviders.mjs` yourself (implementing `setTxt` and `removeTxt` is enough); for a domain on neither, use `local-ca` or `custom`.
- The local CA signs one server certificate covering `proxy.host`, `proxy.domains` and their wildcard subdomains; you install trust yourself and devhub never elevates privileges; there is no revocation (CRL／OCSP) or root CA rotation, so changing the root CA means deleting the files and recreating them.
- Your own certificate isn't renewed, and encrypted private keys aren't supported; there is a single certificate file pair, which must cover every extra domain.
- Extra listeners have no port-80 redirect; different extra domains can't use different DNS providers or tokens; `proxy.rules` apply only on the main listener and `proxy.host`.
- HTTP/2 (ALPN) is supported on the browser side and the backend is always HTTP/1.1; there is no HTTP/3, compression or caching; WebSocket over HTTP/2 (extended CONNECT) isn't supported, and browsers fall back to HTTP/1.1.
- There are no multiple upstreams or load balancing; Let's Encrypt mode doesn't request wildcard certificates, so subdomain routes need `local-ca` or your own wildcard certificate.
