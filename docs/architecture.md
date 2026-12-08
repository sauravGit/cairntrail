---
title: Architecture
description: Packages, data flow, and where each guarantee is enforced.
---

## Packages

| Package                              | Role                                                                                                                                              |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core` (`@cairntrail/core`) | contracts, registry and scope, admission, adapters, sanitized mirror, engine wrapper, ledger and receipts, redaction, activity log, service layer |
| `packages/cli` (`cairntrail`)        | CLI, stdio MCP server, loopback monitor; bundled into one file                                                                                    |
| `packages/vscode`                    | VS Code extension: MCP server definition provider for Copilot Chat, status bar, commands, sidebar                                                 |
| `installer/`                         | `install.sh`, `uninstall.sh`, templates for `.mcp.json` and the Claude skill                                                                      |
| `site/`                              | Astro Starlight docs and the project page                                                                                                         |
| `brand/`                             | tokens, SVG logos, rendered PNGs                                                                                                                  |

## Data flow

```mermaid
sequenceDiagram
  participant CC as Claude Code
  participant MCP as cairntrail mcp (per project)
  participant Core as core
  participant Ledger as ledger + receipts
  participant CP as Copilot Chat
  CC->>MCP: cairntrail_publish(decision, rationale, files)
  MCP->>Core: requireProject(root)
  Core->>Ledger: append rev N (hash chained), publish receipt
  CP->>MCP: cairntrail_refresh
  MCP->>Core: ingest (discover, admit, sanitize, index)
  Core->>Ledger: acquire for copilot-chat (rev k to N), acquire receipt
  Core-->>CP: handoff: changes since k, decisions, rejected, failed, next, stale, evidence
```

## Where each guarantee lives

| Guarantee                                                    | Enforced in                                                                          |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Only registered roots are projects; no implicit parent scope | `projects.ts` (`checkRegistrable`, `requireProject`)                                 |
| Scope before persistence                                     | `admission.ts` (pure), `ingest.ts`                                                   |
| Scope before retrieval                                       | per-project `index.db` and ledger; `service.search` never widens                     |
| No raw secrets anywhere derived                              | `mirror.ts` sanitizes before the engine runs; `redact.ts` everywhere else            |
| Happens-before                                               | `ledger.ts`: lock, append, fsync before returning; acquire reads under the same lock |
| Stale claims                                                 | `ledger.ts` `resolveItems` (file SHA-256 at read time)                               |
| Monitor safety                                               | `monitor/server.ts`                                                                  |
| Installer reversibility                                      | `install.sh` manifest with before/after hashes; `uninstall.sh`                       |

## Extending to another agent

Add a `SourceAdapter` (`discover`, `defaultRoots`, `engineEnv`) that yields scope signals and a
mirror layout the engine can read, add the agent id to `AgentId`, and add fixtures. The ledger,
receipts, admission and delivery do not change.
