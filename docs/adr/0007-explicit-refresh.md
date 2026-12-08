---
title: "ADR 0007: Explicit refresh instead of hooks in v0.1"
description: Why Cairntrail does not inject context automatically.
---

Status: accepted, 2026-12-08.

Claude Code's `SessionStart` hook could inject the handoff into every new session. Copilot Chat
has no equivalent that we could verify. Injecting automatically would also change what an
already-open conversation knows without the user seeing it, and would send context to the model
provider on every session start, including sessions that do not need it.

v0.1 therefore uses explicit refresh everywhere: the `cairntrail-refresh` skill in Claude Code,
the **Cairntrail: Refresh context** command in VS Code, and the `cairntrail_refresh` tool in
both. Receipts make an explicit refresh exact: the agent is told what changed since its last
one. Hooks may be added later, opt-in, once tests cover them.
