---
description: Turn on devhub plugin autoupdate and check for a new version (edits ~/.claude/settings.json after a backup)
---

Run in order and report the results:

1. `node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs" plugin autoupdate on`: enables Claude Code's marketplace autoupdate (idempotent; writes nothing when already on; backs up before writing).
2. `node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs" plugin check`: compares the remote and local versions.

When a new version exists, relay the update command from the output and let the user decide whether to run it; do not update on your own. Claude Code must be reopened after an update. The output says whether the update needs a devhub server restart (if not, refreshing the admin page is enough); when it does, ask the user to restart the server (services are unaffected) and do not restart it yourself. If the check fails, give the reason (commonly GitHub is unreachable because of the network or a proxy).
