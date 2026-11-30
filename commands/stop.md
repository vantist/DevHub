---
description: Stop the devhub server (managed services keep running)
---

Run `node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs" server stop --json`.

Report whether it stopped. Managed services keep running. An instance with no server.json record (for example one started directly from a clone) is not stopped: report the error as is and let the user handle it.
