# Workspace locks

A locked git worktree must not be cleaned up or deleted. Lock one that services or scripts depend on: `devhub lock <path> --reason "<why>"` (or `--here`; MCP `devhub_lock {action: "lock"}`). `devhub locks` lists locks plus hardcoded paths that are missing or unlocked.

Never remove a locked worktree, and never get around the lock with `rm -rf` or `git worktree remove -f -f`. To unlock, run `devhub unlock <path>`. For a lock that is not yours it refuses (exit 5) and shows the reason, creator and time: read them and judge whether removing the lock is safe; if you cannot tell, ask the user. Only then add `--override` (MCP `override: true`).
