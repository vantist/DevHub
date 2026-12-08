---
description: Restart this worktree's devhub services and confirm they are up
argument-hint: "[service (key, port, /path or display name)...]"
---

Run `node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs" restart --here --reason "<what you are testing and which PR or branch>" --json $ARGUMENTS`. Fill in the reason yourself from the current task; the call is rejected without it. With service arguments, only those restart.

Report each service's `status` and port; on failure include the key lines of `logTail`. For exit codes 3, 4 and 5, follow the devhub skill: stop and report to the user, do not start devhub on your own, and do not add `--force-switch`.
