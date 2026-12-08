---
title: How it works
description: Sources, admission, the sanitized mirror, the ledger, receipts and delivery.
---

```mermaid
flowchart TB
  subgraph Sources [Transcript sources, read only]
    CC[Claude Code<br/>~/.claude/projects]
    CP[Copilot Chat<br/>VS Code workspaceStorage]
  end
  CC --> A[Adapters<br/>discover + scope signals]
  CP --> A
  A --> P{Admission<br/>policy}
  P -- admitted --> M[Sanitized mirror<br/>per project]
  P -- quarantined --> Q[Counted with reason,<br/>never indexed]
  P -- rejected --> R[Counted only]
  M --> E[deja-vu engine<br/>isolated index]
  L[(Continuity ledger<br/>hash chain + receipts)]
  E --> H[Handoff]
  L --> H
  H --> MCP[MCP server<br/>one per project]
  MCP --> C1[Claude Code]
  MCP --> C2[Copilot Chat]
  C1 -- publish --> L
  C2 -- publish --> L
  H --> UI[Loopback monitor]
```

## 1. Register a project

`cairntrail project add ~/code/my-app` records one canonical root (symlinks and case resolved).
Home, `/`, any ancestor of a registered project, and any folder you `deny` can never be
registered. There is no implicit scope: commands outside a registered root fail with exit
code 3.

## 2. Discover and admit

Adapters find transcripts and extract **scope signals**:

- Claude Code: the `cwd` recorded on each JSONL record.
- Copilot Chat: the workspace folder in `workspace.json`, plus `workingDirectory` in the
  session header when present.

The admission policy is a pure function. A session is **admitted** only if every signal lies
inside the target project. If it touches the target and anything else, it is **quarantined**
(`mixed-scope`), as are multi-root workspaces, sessions with no signal and unparseable files.
Sessions belonging only to other projects or unregistered folders are **rejected**; their paths
are never stored.

## 3. Sanitize, then index

Each admitted transcript is parsed record by record, secrets are redacted, and the result is
written to a per-project **mirror** (mode 0700/0600). The bundled
[deja-vu](https://github.com/vshulcz/deja-vu) engine indexes only that mirror, with a sandboxed
`HOME` and offline mode, so raw transcript bytes never reach any index, and a project's index
physically cannot contain another project's sessions.

## 4. Publish and acquire

Agents publish items through the `cairntrail_publish` MCP tool. Each publication gets the next
revision number and is chained by SHA-256 to the previous one. Files an item cites are hashed,
so a later change to the file marks the item **stale**. A publication can **supersede** an
earlier one.

`cairntrail_refresh` re-reads sources, then **acquires**: it returns all items since the
consumer's last acquired revision, writes an acquire receipt, and advances that consumer's
revision. Claude Code and Copilot Chat each track their own revision.

## 5. Deliver and inspect

- Claude Code: a project-scoped MCP server in `.mcp.json` and a `cairntrail-refresh` skill.
- VS Code: the extension registers the same server for Copilot Chat, plus a status bar item,
  commands and a sidebar.
- The monitor (`cairntrail monitor`) shows the whole picture on `127.0.0.1`.

Hooks are not used in v0.1: refresh is explicit, so an already-open conversation is never
silently changed. See [ADR 0007](../adr/0007-explicit-refresh/).
