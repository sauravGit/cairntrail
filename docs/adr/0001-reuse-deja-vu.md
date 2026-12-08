---
title: "ADR 0001: Reuse deja-vu as the transcript engine"
description: Why Cairntrail wraps deja-vu instead of building transcript parsing and search.
---

Status: accepted, 2026-12-08.

## Context

Cairntrail needs to parse Claude Code and Copilot Chat transcripts, index them and search them.
Three open-source candidates were evaluated at pinned commits: vshulcz/deja-vu, dosu-ai/seshi
and letta-ai/trajectory.

## Decision

Use **deja-vu v0.25.4** (MIT) as a pinned subprocess through its versioned `--json` surface.

- It already parses both formats, including Copilot Chat's JSONL and legacy JSON, and ships
  fixtures for them.
- It runs fully offline (`DEJA_OFFLINE=1`), as a single static binary with signed checksums and
  build provenance attestations, so it can be verified at install time.
- Its Go packages are `internal/`, so it cannot be imported; the CLI JSON envelope
  (`schema_version: 2`) is its stable contract.

The alternatives were checked on 2026-12-08:

| Candidate           | Commit              | License    | Claude Code | Copilot Chat (VS Code)             | Notes                                                                         |
| ------------------- | ------------------- | ---------- | ----------- | ---------------------------------- | ----------------------------------------------------------------------------- |
| vshulcz/deja-vu     | `36a2db7` (v0.25.4) | MIT        | yes         | yes                                | offline binary, attested releases                                             |
| dosu-ai/seshi       | `9bf1bdf`           | MIT        | yes         | not listed                         | capture via agent hooks; storage can be S3, R2 or local; OpenTelemetry export |
| letta-ai/trajectory | `f80a5f1`           | Apache-2.0 | yes         | no (has Copilot **CLI**, not Chat) | TypeScript normalization library, 20 adapters                                 |

Neither alternative reads VS Code Copilot Chat sessions, which v0.1 requires. trajectory is the
strongest candidate for future adapters (it is a library with a normalized schema); a Copilot
Chat adapter contributed upstream would make it a drop-in option. seshi's hook-based capture
and cloud storage options do not fit the no-hooks, local-only v0.1 design.

## Consequences

- Cairntrail must close the engine's scope gaps itself (ADR 0003).
- Format changes surface as contract-test failures, which we report upstream rather than fork.
- Upgrading the engine is a deliberate change: new version, new SHA-256 pins, contract tests.
