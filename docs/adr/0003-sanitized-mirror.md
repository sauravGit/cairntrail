---
title: "ADR 0003: Per-project sanitized mirror and isolated index"
description: How scope and redaction are enforced before anything is indexed.
---

Status: accepted, 2026-12-08.

## Context

The engine indexes whatever directories it is pointed at, groups sessions by a basename-like
project name, ignores symlinks, keeps deleted transcripts, and its redaction missed a planted
secret. Filtering results after search would leave other projects' data and raw secrets in the
index.

## Decision

For each registered project, Cairntrail keeps a **mirror**: admitted transcripts only, parsed
record by record, redacted, re-serialized, written with mode 0600. The engine gets one index
per project, pointed only at that mirror, with a sandboxed `HOME`. When the mirror loses a file
the index is rebuilt.

Hardlinks and symlinks were tried first: symlinks are ignored by the engine, and hardlinks
expose raw bytes (the redaction test caught a secret in the index).

## Consequences

- There is no global index, so there is nothing to fall back to.
- Disk use roughly doubles for admitted transcripts only.
- The mirror also provides retention after a client deletes its transcript (180 days).
