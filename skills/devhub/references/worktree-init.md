# Worktree initialization

The first time a service starts in a new worktree, devhub copies git-ignored config files from the project's main checkout and sets up `node_modules` (a link to the main checkout when the lockfile is identical, a real install otherwise). Projects without a config are unaffected. Do not overwrite a project that already has one (`--overwrite` needs the user's consent).

## Set it up

1. Suggest: `devhub worktree-init suggest --all --json`. It reads only each configured service's cwd and envFile scope and lists paths, never contents. For a single service: `suggest --service <service>`.
2. Review the output, then write it:
   - project level: `devhub worktree-init set --all --file <json>` (many projects) or `devhub worktree-init set <project>`.
   - service level: `devhub service update <service> --set 'worktreeInit={...}'`. `copy` paths are relative to the service cwd; a leading `/` means the worktree root. Service level merges with project level: `copy` is a union, `deps` overrides.
3. Inspect: `devhub worktree-init show [project]`. Redo for an existing worktree: `devhub worktree-init apply <project> --worktree <path> [--force]`.

## `run` commands

Optional `run` (project or service level) is a list of commands executed once per worktree after initialization, in the worktree root (project level) or the service cwd (service level). Environment: `DEVHUB_MAIN_CHECKOUT`, `DEVHUB_WORKTREE`. A failing command stops the service from starting. Use it for local-only setup that copying cannot do.

Example: `next.config.ts` is tracked by git, but the main checkout hides local edits with skip-worktree.

```sh
devhub service update web --set 'worktreeInit={"run":["cp \"$DEVHUB_MAIN_CHECKOUT/src/frontend/next.config.ts\" next.config.ts","git update-index --skip-worktree next.config.ts"]}'
```
