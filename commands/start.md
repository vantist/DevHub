---
description: Start the devhub server in the background (no clone needed)
---

Run `node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs" server start --json`.

Report whether it started or was already running (with pid, root, version). If `notes` says binding the proxy (443/80) failed, say why; the management API still works. If `hint` is present, relay it by `relation`: for `newer` (`updateAvailable` true) suggest the user run restart to switch to this plugin's version; `same` is informational (different source directory) and `older` means this copy is older than the running one, so do not suggest a restart for either. Exit code 6 means port 4999 is held by a non-devhub process: stop and report it, and leave that process alone.
