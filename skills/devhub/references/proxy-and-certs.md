# HTTPS proxy, certificates and DNS tokens

## Commands

- `devhub proxy status` shows the built-in proxy; `rebind` rebinds 443/80; `logs [--tail N]` reads its log.
- `devhub proxy renew --yes` requests a Let's Encrypt certificate (rate limited; consent required).
- `devhub tls show` shows settings and whether each DNS token is set (never its value). `tls test --set k=v` tests a config without saving it; when host name resolution fails it queries public DoH to tell "no or wrong A record" from "public DNS says 127.0.0.1 but this machine cannot resolve it" (negative caching in the local DNS: wait or flush the DNS cache; otherwise DNS rebinding protection), and only the last case calls for editing the hosts file (Windows `C:\Windows\System32\drivers\etc\hosts` as Administrator, macOS／Linux `/etc/hosts` with sudo). With DuckDNS, `tls.duckdnsSetIp` is on by default and the test sets the A record to 127.0.0.1 itself; if the user turned it off, Cloudflare is used, or setting failed, the result says devhub will not (could not) update their DNS records and what they must do: relay that to the user. `tls test --set-ip --yes` sets the DuckDNS A record once (changes public DNS, consent required). `tls apply --set k=v --yes` rewrites proxy config and may reissue the certificate (consent required; `--reissue` is needed when the hostname or provider changes in Let's Encrypt mode).
- `devhub ca path` and `devhub ca trust` (local CA mode, `tls.mode=local-ca`) print the root CA path and per-platform trust commands. They only print: tell the user to run them.

## Trailing slash on stripped prefixes

For a service with `stripPrefix` or `rewritePrefix`, a browser request (GET or HEAD, `Accept` includes `text/html`) for exactly `/<path>` without the trailing slash gets a 302 to `/<path>/` (query kept, `Cache-Control: no-store`), so the page's relative assets resolve under the prefix instead of the domain root. API calls, curl and POST are forwarded as before. Always on; a matching `proxy.rules` entry takes precedence.

## Routing by host name, port and upstream address

By default every service is reached at `https://<proxy.host>/<path>` (port 443) and devhub forwards to `127.0.0.1:<port>`. Three optional service fields and one proxy field change that. Without them nothing changes. The admin UI `/devhub/`, the `/` redirect and `proxy.rules` stay on the main listener and `proxy.host` only.

| Field | Where | Effect |
|---|---|---|
| `host` | service | Matches only requests for this host name. |
| `proxy.domains` | proxy config | Extra domains, each with its own certificate. A domain listed here serves only the services whose `host` names it. |
| `listen` | service | Extra HTTPS port, bound on `127.0.0.1`. The service is served only on that port, not on 443. |
| `upstreamHost` | service | Address devhub forwards to: `127.0.0.1` (default), `::1` or `localhost`. Nothing else is accepted. |

Pick the case that matches what the user is testing:

1. **Route by FQDN** (each FQDN isolated, as in production). Add the domain, then give the service that `host`. In Let's Encrypt mode adding a domain requests a certificate: ask the user first.

   ```sh
   devhub tls apply --set 'domains=["share.example.dev"]' --yes
   devhub service update artifactShell --set host=share.example.dev --set path=/
   ```

   ```json
   "proxy": { "host": "dev.example.com", "domains": ["share.example.dev"] },
   "services": { "artifactShell": { "host": "share.example.dev", "path": "/", "port": 8443 } }
   ```

   A service without `host` is not reachable on `share.example.dev`. A `host` that is not in `proxy.domains` still works, but shares the main certificate and is not isolated.

2. **Same domain, route by port** (for example `https://dev.example.com:8444`). Services with the same `listen` share one listener and are split by `path`.

   ```json
   "services": {
     "artifactShell":   { "path": "/", "port": 5100, "listen": 8444 },
     "artifactContent": { "path": "/", "port": 5200, "listen": 8445 }
   }
   ```

3. **Backend bound to `[::1]` only** (for example ASP.NET Core `applicationUrl` `https://[::1]:5100`). Forwarding to the default `127.0.0.1` fails with "backend not running"; set `upstreamHost`.

   ```json
   "services": { "api": { "path": "/api", "port": 5100, "upstreamHost": "::1" } }
   ```

4. **The app picks its mode from the port in `Host`** (it expects the browser at `:8444` and listens on `8444` itself). Use the same number for `listen` and `port`, and bind the backend to `[::1]`: devhub holds `127.0.0.1:8444`, so `upstreamHost` must be `::1` or the save is rejected as forwarding to itself. The backend receives `Host: dev.example.com:8444`.

   ```json
   "services": { "artifactShell": { "path": "/", "port": 8444, "listen": 8444, "upstreamHost": "::1" } }
   ```

`devhub proxy status` lists each extra listener (`listening`, `in-use`, `error`). A port in use by another program does not affect the other listeners; free it, then `devhub proxy rebind`.

## DNS provider tokens (Cloudflare, DuckDNS)

Only the user enters the token, in the admin UI. Do not ask for it, handle it, or ask the user to paste it into the chat. Do not run `tls … --token-stdin` or `--token-file`; those are the user's own terminal alternative.

When a token is missing or wrong (`tls show` says not set, a `tls test` or `proxy status` message, a failed certificate request), pass the guidance in that message to the user:

> Open `https://<proxy domain>/devhub/` (without a proxy: `http://127.0.0.1:4999`), top-right Settings (設定 in the Traditional Chinese UI) → Certificate: choose "Let's Encrypt" → DNS provider → token field, fill it in and press Apply. Don't paste the token to me.

After the user says it is done, run `devhub tls test` to confirm. The admin API token (`devhub server token`) is a different thing: CLI only, contents never shown.

## Secrets in exports

`devhub config export` masks fields named token, secret, password and similar as `***`. A secret written by hand inside a `cmd` string is not detected; check before pasting the export anywhere.
