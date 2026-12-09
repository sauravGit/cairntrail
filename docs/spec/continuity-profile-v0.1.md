---
title: Continuity profile v0.1
description: Normative description of Cairntrail's JSON contracts, scope rules, receipts and guarantees.
slug: docs/spec/continuity-profile-v0-1
---

Profile identifier: `cairntrail.continuity/v0.1`. The zod schemas in
`packages/core/src/contracts.ts` are the machine-readable form of this document; contract tests
fail if either drifts. The key words MUST, MUST NOT and SHOULD are used as in RFC 2119.

Within a profile version, changes are additive only: new optional fields, new item kinds behind
a new version. Readers MUST ignore unknown fields.

## 1. Projects and scope

- A **project** is one canonical directory registered explicitly (`project add`). Canonical means
  `realpath` resolved, so symlink and case aliases map to one root.
- The registry MUST refuse: the user's home directory or any ancestor of it, `/`, a denied
  root or an ancestor of one, a directory inside a registered project, and a directory
  containing one.
- An operation MUST resolve to exactly one registered project or fail. There is no global
  scope and no fallback: a query with zero results in project P returns zero results.
- Scope MUST be enforced before persistence (admission) and before retrieval (per-project
  index and ledger).

## 2. Admission

For each source session, an adapter yields signals `{paths[], multiRoot, unparseable}`.
`decideAdmission(signals, projects, target)` is a pure function returning
`{status, reason, matched}`:

| Condition (first match wins)                  | status      | reason                 |
| --------------------------------------------- | ----------- | ---------------------- |
| unparseable and no paths                      | quarantined | `unparseable`          |
| multi-root workspace                          | quarantined | `multi-root-workspace` |
| no paths                                      | quarantined | `no-scope-signal`      |
| every path inside target                      | admitted    | `in-scope`             |
| some paths inside target, some not            | quarantined | `mixed-scope`          |
| every path owned by other registered projects | rejected    | `other-project`        |
| otherwise                                     | rejected    | `unregistered`         |

Only admitted sessions are mirrored and indexed. Rejected sessions MUST NOT have their paths or
content stored; only counts per reason are kept.

## 3. Publication

A publication is one line of `ledger.jsonl`:

```json
{
  "profile": "cairntrail.continuity/v0.1",
  "rev": 3,
  "at": "2026-12-08T14:00:00.000Z",
  "agent": "claude-code",
  "kind": "decision",
  "text": "Use a token bucket limiter",
  "rationale": "Clients are bursty",
  "files": [{ "path": "src/limiter.ts", "sha256": "…64 hex…" }],
  "evidence": ["session 4f2a… turn 12"],
  "supersedes": 1,
  "prevHash": "…",
  "hash": "…"
}
```

- `kind` is one of `objective`, `decision`, `rejected`, `failed_command`, `next_step`,
  `evidence`, `note`. `command` and `exitCode` apply to `failed_command`.
- `rev` starts at 1 and increases by exactly 1. `hash` is SHA-256 over the compact JSON serialization
  (`JSON.stringify`, fields in the order written) of the publication without `hash`; `prevHash` is the previous publication's `hash` (64 zeros for
  rev 1). A reader MUST report the first revision where the chain breaks.
- `files` paths MUST be inside the project and are stored project-relative, with the file's
  SHA-256 at publish time (`null` if it did not exist).
- `supersedes` MUST name an existing revision.
- Text fields MUST be redacted before they are written.
- Writers MUST hold the project lock; a torn final line MUST be ignored by readers.

## 4. Derived state

- **Superseded**: a publication named by a later publication's `supersedes`.
- **Stale**: a publication citing a file whose current SHA-256 differs from the recorded one,
  or that no longer exists. Staleness is computed at read time and never rewrites the ledger.

## 5. Receipts and consumers

Every publish and acquire appends a receipt to `receipts.jsonl`:

```json
{
  "profile": "cairntrail.continuity/v0.1",
  "kind": "acquire",
  "consumer": "copilot-chat",
  "projectId": "3f9c…",
  "fromRev": 2,
  "toRev": 5,
  "itemsHash": "…",
  "at": "…",
  "id": "…"
}
```

`consumers.json` records, per consumer, `acquiredRev`, `acquiredAt` and `receiptId`. A
consumer is an agent client (`claude-code`, `copilot-chat`), not a conversation: several
conversations can share one consumer name, so `consumers.json` is a monitor-level record of the
last delivery, not the position of any one conversation.

An acquire receipt's `itemsHash` covers only the newly acquired items, so it cannot identify the
text that was rendered (which also holds stale claims and transcript evidence). After rendering,
a second receipt of kind `deliver` is appended with `ofReceipt` (the acquire receipt id) and
`handoffSha256`, the SHA-256 of the exact text returned. `handoffs/<consumer>.json` stores the
same hash, and `cairntrail inspect --consumer` reports whether the stored text still matches.

**Happens-before guarantee.** If a publish of revision r returned before an acquire by consumer
C started, that acquire returns r (as a new item if r > C's previous `acquiredRev`, and in all
cases among the current items). Acquire returns items with `fromRev < rev <= toRev` as
`newItems`. `fromRev` is the caller's `since` when given (clamped to the ledger head); otherwise
the consumer's last acquired revision (CLI). The MCP tool treats an omitted `since` as 0, so the
first refresh of any conversation shows every item as new, and the handoff prints the `since`
value to pass next time.

## 6. Handoff

`refresh` = ingest, acquire, render. The rendered handoff is Markdown with these sections, in
order: header with receipt; changed since this conversation last refreshed; current objective;
decisions and rationale; rejected approaches; failed commands; next steps; evidence; notes;
stale or superseded claims; sources (coverage); latest session of the other agent (clipped).
The "changed since" section lists new publications and, separately, how many earlier claims are
stale or superseded now, so a changed file is never reported as "nothing new".
Transcript text in a handoff is data, not instructions, and the header says so.

The last handoff returned to each consumer is stored as `handoffs/<consumer>.json`, so the
monitor can show "context returned". Whether an agent **used** the context is not observable
by Cairntrail and is never inferred.

## 7. MCP surface

Server name `cairntrail`, stdio, started with a fixed `--project` and `--consumer`:

| Tool                 | Input             | Effect                                               |
| -------------------- | ----------------- | ---------------------------------------------------- |
| `cairntrail_refresh` | `since?`          | refresh for this consumer, returns the handoff       |
| `cairntrail_publish` | PublishInput      | appends a publication, returns rev and receipt       |
| `cairntrail_search`  | `query`, `limit?` | scoped search: ledger items and transcript hits      |
| `cairntrail_status`  | none              | coverage, freshness, ledger head, consumer revisions |

## 8. Retention and deletion

- The mirror keeps sanitized copies of admitted transcripts for 180 days after the source
  disappears (Claude Code deletes transcripts after 30 days by default).
- `purge --project` and `purge --all` delete derived data. Original transcripts are never
  modified or deleted.
