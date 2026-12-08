---
title: FAQ
description: Common questions about scope, privacy and behavior.
---

**Does Cairntrail upload my transcripts?**
No. It makes no outbound network requests (the monitor only listens on 127.0.0.1) and runs the engine offline. But the handoff it
returns to Claude Code or Copilot Chat is sent by them to their model providers.

**Why must I register each project?**
So that context never leaks between repositories. A folder that contains projects, such as
`~/code`, is never a project, and you can `deny` it to make that permanent.

**I have two repositories called `app`. Will they mix?**
No. Projects are identified by canonical path, and each has its own index.

**Why was my session quarantined?**
Its working directory touched this project and something else, it came from a multi-root VS
Code workspace, or it had no scope signal. `cairntrail status` and the monitor show the reason.
Quarantined sessions are never indexed.

**Does it change my open Copilot conversation automatically?**
No. Refresh is explicit. When you refresh, the handoff lists exactly what changed since that
conversation's last refresh.

**Does it commit anything to my repository?**
No. The installer can add `.mcp.json` and `.claude/skills/cairntrail-refresh/` to the project
you chose, after asking; whether you commit them is up to you.

**How do I remove everything?**
`bash ~/.local/lib/cairntrail/<version>/uninstall.sh --purge`. Your configs are restored from
backups and all derived data is deleted. Original transcripts are never touched.

**Does Cairntrail know whether the agent used the context?**
No. It records what it returned, with a receipt. Whether the agent used it is visible only in
the agent's answer, and the monitor keeps the two separate.
