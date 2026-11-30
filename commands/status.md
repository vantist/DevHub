---
description: Show the state of devhub-managed services (read-only)
argument-hint: "[service (key, port, /path) | stack]"
---

Run `node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs" status --json $ARGUMENTS` and show a table: service, status, port, worktree, claimed or not. Exit code 4 means devhub is not running: report it to the user.
