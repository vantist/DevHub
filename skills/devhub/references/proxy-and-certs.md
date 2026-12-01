# HTTPS proxy, certificates and DNS tokens

## Commands

- `devhub proxy status` shows the built-in proxy; `rebind` rebinds 443/80; `logs [--tail N]` reads its log.
- `devhub proxy renew --yes` requests a Let's Encrypt certificate (rate limited; consent required).
- `devhub tls show` shows settings and whether each DNS token is set (never its value). `tls test --set k=v` tests a config without saving it; when host name resolution fails it queries public DoH to tell "no or wrong A record" from "public DNS says 127.0.0.1 but this machine cannot resolve it" (negative caching in the local DNS: wait or flush the DNS cache; otherwise DNS rebinding protection), and only the last case calls for editing the hosts file (Windows `C:\Windows\System32\drivers\etc\hosts` as Administrator, macOS／Linux `/etc/hosts` with sudo). With DuckDNS, `tls.duckdnsSetIp` is on by default and the test sets the A record to 127.0.0.1 itself; if the user turned it off, Cloudflare is used, or setting failed, the result says devhub will not (could not) update their DNS records and what they must do: relay that to the user. `tls test --set-ip --yes` sets the DuckDNS A record once (changes public DNS, consent required). `tls apply --set k=v --yes` rewrites proxy config and may reissue the certificate (consent required; `--reissue` is needed when the hostname or provider changes in Let's Encrypt mode).
- `devhub ca path` and `devhub ca trust` (local CA mode, `tls.mode=local-ca`) print the root CA path and per-platform trust commands. They only print: tell the user to run them.

## DNS provider tokens (Cloudflare, DuckDNS)

Only the user enters the token, in the admin UI. Do not ask for it, handle it, or ask the user to paste it into the chat. Do not run `tls … --token-stdin` or `--token-file`; those are the user's own terminal alternative.

When a token is missing or wrong (`tls show` says not set, a `tls test` or `proxy status` message, a failed certificate request), pass the guidance in that message to the user:

> Open `https://<proxy domain>/devhub/` (without a proxy: `http://127.0.0.1:4999`), top-right Settings (設定 in the Traditional Chinese UI) → Certificate: choose "Let's Encrypt" → DNS provider → token field, fill it in and press Apply. Don't paste the token to me.

After the user says it is done, run `devhub tls test` to confirm. The admin API token (`devhub server token`) is a different thing: CLI only, contents never shown.

## Secrets in exports

`devhub config export` masks fields named token, secret, password and similar as `***`. A secret written by hand inside a `cmd` string is not detected; check before pasting the export anywhere.
