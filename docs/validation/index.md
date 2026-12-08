---
title: Validation
description: The evidence behind every claim Cairntrail makes, feature by feature.
---

Every third-party behavior Cairntrail relies on is cited below with the source and the pinned
version it was checked against. Each feature carries one status: **documented**,
**source-reviewed**, **fixture-tested** or **live-verified**. A feature is never marked
live-verified from unit tests alone.

## Feature status

| Feature                                                                    | Spec      | Status                                                    | Tests                                      |
| -------------------------------------------------------------------------- | --------- | --------------------------------------------------------- | ------------------------------------------ |
| Explicit registry, denied roots, no implicit parent scope                  | spec 1    | fixture-tested, mutation-tested                           | `scope.test.ts`                            |
| Same-basename repositories stay separate                                   | spec 1    | fixture-tested                                            | `scope.test.ts`                            |
| Symlink and case aliases resolve to one root                               | spec 1    | fixture-tested                                            | `scope.test.ts`                            |
| Zero results never fall back to another project                            | spec 1    | fixture-tested                                            | `scope.test.ts`                            |
| Admission policy (admit, reject, quarantine with reasons)                  | spec 2    | fixture-tested, property-based, mutation-tested           | `admission.property.test.ts`               |
| Claude Code adapter                                                        | spec 2    | source-reviewed, fixture-tested                           | `ingest.test.ts`, `purge-contract.test.ts` |
| Copilot Chat adapter (JSONL and legacy JSON)                               | spec 2    | source-reviewed, fixture-tested                           | `ingest.test.ts`, `edges.test.ts`          |
| Ingestion: idempotent, truncated tail, concurrent, visible parse warnings  | spec 2    | fixture-tested                                            | `ingest.test.ts`                           |
| Redaction everywhere (mirror, index, ledger, UI, logs, handoffs)           | security  | fixture-tested                                            | `redaction.test.ts`                        |
| Ledger hash chain, publish and acquire receipts                            | spec 3, 5 | fixture-tested, mutation-tested                           | `ledger.test.ts`                           |
| Concurrent writers from two processes                                      | spec 3    | fixture-tested                                            | `ledger.test.ts`                           |
| Stale and superseded claims                                                | spec 4    | fixture-tested                                            | `ledger.test.ts`                           |
| Retention of client-deleted transcripts, deletion and purge                | spec 8    | fixture-tested                                            | `ingest.test.ts`, `cli.test.ts`            |
| MCP server tools                                                           | spec 7    | fixture-tested (in-memory transport)                      | `mcp-monitor.test.ts`                      |
| Monitor security (Host, Origin, token, CSRF, CSP, escaping)                | security  | fixture-tested                                            | `mcp-monitor.test.ts`                      |
| VS Code extension: activation, scope detection, MCP definition             |           | fixture-tested in VS Code 1.101.0 and stable              | `packages/vscode/test`                     |
| Installer: fresh, reinstall, dry run, checksum, attestation, exact restore |           | fixture-tested (sandboxed HOME), both architectures in CI | `installer.test.ts`                        |
| Engine contract (deja-vu JSON schema 2)                                    |           | contract-tested                                           | `purge-contract.test.ts`                   |
| Claude Code to Copilot Chat handoff, both directions                       |           | live: pending                                             | [live acceptance](../live-acceptance/)     |

## Pages

- [Claude Code](claude-code/): transcript format, project MCP, skills, retention.
- [Copilot Chat and VS Code](copilot-chat/): storage layout, MCP provider API, chat command.
- [deja-vu engine](deja-vu/): license, network behavior, CLI surface, verified gaps.
- [CI runners](ci-runners/): macOS labels and architectures.
- [Test strategy and gates](testing/): coverage, mutation, contract tests.
