# Adding a project to devhub

Flow: SKILL.md, "Project not in devhub yet". Nothing here writes config; only `service add` does, and only after the user confirmed.

## `devhub service suggest --here [--json]`

Scans the current project and prints candidates. Works without a running devhub (then `repo` and conflict marks are missing). Each candidate has:

- `config`: the exact JSON for `devhub service add` (key, label, repo, cwd, cmd, port, path, healthcheck, envFile, prestart, role; compose: `composeFile`, `project`).
- `evidence`: the files and values that led to each field.
- `confidence`: `high` (port written in a config or script), `medium` (framework default, `.env` PORT or compose), `low` (guess; confirm before use).
- `notes`: renames for key, port or path conflicts with existing services, and things to double-check.

## What it detects

| project | signals | port from |
|---|---|---|
| Node | `package.json` scripts `dev`, `start`, `serve`; Vite, Next, Nuxt, Astro, SvelteKit, Angular, Remix, CRA, Express, Fastify, NestJS | script text, `.env` PORT, framework default; fixed with `-- --port N` or `env.PORT` |
| .NET | `Properties/launchSettings.json` profile with `applicationUrl` | the http URL |
| Python | `manage.py` (Django), FastAPI/uvicorn, Flask | `.env` PORT, framework default |
| compose | `compose.y(a)ml`, `docker-compose.y(a)ml` with published ports | first published port |
| Procfile | `web:` process | `.env` PORT, else 5000 |

Package managers come from the lockfile: it sets the `prestart` install step (`when: changed`, watching the lockfile). Subdirectories (and one level under `src`, `apps`, `packages`, `services`, `backend`, `frontend`) are scanned too, so a monorepo yields one candidate per app.

## Presenting and editing

- Show every field per candidate, with its evidence. Mark `low` confidence and each note.
- Honor changes the user asks for (key, port, `cmd`, which candidates to keep) before `service add`; keep `cmd` and `port` consistent.
- `.env` files are only listed as `envFile`, never read beyond PORT. Secrets stay out of the config; new worktrees receive ignored config files through [worktree-init.md](worktree-init.md).
- Verify with `devhub restart --here --reason "…"`; failures: [troubleshooting.md](troubleshooting.md).

## Telling future agents (optional)

`devhub agents-hint [--here]` prints a short note for the project's `AGENTS.md` or `CLAUDE.md`: the servers are managed by devhub, how to run them. Read-only; with `--here` and a running devhub it names the project's service keys. Offer it after a successful add, or when the user asks; show the text, and write it into a project file only after the user said yes and named the file. No CLI (MCP only): describe the same note and let the user place it.
