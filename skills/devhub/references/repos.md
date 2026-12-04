# Repo list

Worktrees come from `git worktree list`. Orca, when installed, only adds project names; devhub works fully without it, and worktrees made with plain `git worktree add` (Claude Code, Codex) show up too.

devhub knows a repo from one of these sources (`source` in `devhub repo list --json`):

| source | how it gets there | lifetime |
|---|---|---|
| `config` | the user agreed and you ran `devhub repo add`, or they used the admin UI "⋯ → Repo list" or `repos` in the config file | permanent, named |
| `discovered` | an agent called devhub from inside the repo, or a service ran from one of its worktrees | kept in devhub's state, named after the folder (or the service's `repo`) |
| `orca` | Orca's project list | managed in Orca |

## `devhub repo list --json`

- `repos[]`: `name`, `path` (main checkout), `source`, `saved` (`false` only for `discovered`), `worktrees` (count).
- `current`: the repo that contains cwd, or `null` when cwd is not inside a git repo.

## Adding (after the user agreed)

`devhub repo add [path] [--name <name>]`, MCP `devhub_repo {action: "add", path, name}`.

- `path`: any directory in the repo (default: cwd). devhub stores the main checkout.
- `name`: defaults to the listed name, else the folder name. It must equal the `repo` field of the repo's services; for a repo without services, use the name the user prefers.
- Already saved: `existed: true`, nothing changes. Not a git repo: exit 1. Name taken by another path, or repo saved under another name: exit 1 with the existing name.

## Removing

`devhub repo remove <name>` (MCP `devhub_repo {action: "remove", name}`) drops it from config `repos`, or from the discovered list. Run it only when the user asks. Orca repos cannot be removed here.

## A service whose repo is not listed

A service starts only from a worktree of a listed repo named like its `repo` field. `devhub restart <service> --worktree <path>` with a path inside the right repo records that repo under the service's name. If the repo is listed under another name, ask the user whether to rename the service's `repo` (`devhub service update`) or add the repo again with `--name`.
