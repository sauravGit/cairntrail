---
title: "ADR 0009: agent-fix rounds, model separation and the goldfish reviewer"
description: Why the self-fixing issue pipeline uses a reusable round workflow, two model families and a context-free reviewer.
---

Status: accepted, 2026-12-09.

## Decision

A maintainer labels an issue `minor`. A Fixer (Claude, `claude-opus-5-5`) proposes a patch and a
Reviewer from a different model family (Gemini, `gemini-4-carbon`) reviews the exact commit. A pull
request opens only when the Reviewer requests no blocking change on that commit. People merge.

## Why two model families

A model reviewing its own output shares its blind spots. The configuration loader refuses a
Fixer and Reviewer from the same family, the same model id, or an id whose prefix does not match
its declared family. There is no fallback: if the Reviewer is unavailable the run fails closed and
the issue is labelled `needs-human`.

## Why a goldfish reviewer

Each round the Reviewer starts with no memory. It receives only the fenced issue text, the diff,
the deterministic verification summary, its own earlier findings and, for those findings, the
Fixer's answers reduced to `{id, kind, evidence}` with the evidence capped at 1500 characters. It
never receives the Fixer's reasoning, plan or free text. Only the Reviewer can mark a finding
resolved.

Compromise, recorded honestly: dropping the Fixer's answers entirely would make the Reviewer
re-raise findings the Fixer fixed or correctly disputed. Id-keyed, capped evidence is the
smallest channel that avoids that. It is still a channel an attacker-influenced Fixer can write
into, so the Reviewer prompt labels it untrusted and the decision rule does not depend on it.

## Why a reusable round workflow called three times

GitHub Actions has no loops over jobs. A reusable workflow called as `round1`, `round2`, `round3`
keeps each round's fixer, verify, reviewer and decision jobs identical and individually
permissioned, makes the round count visible in the run graph, and lets a test assert that the
number of calls equals `limits.max_rounds`. A matrix cannot express "run the next one only if the
last asked for changes". The cost is repetition in the entry workflow, which a test keeps honest.

## Fail-closed decision

Approve only when the verdict is `approve`, no blocker or major finding is open, `head_sha` equals
the commit the verify job built, the round number matches, and verification passed. Malformed,
missing or stale verdicts are failures, never approvals. Round 3 with an open blocker or major
finding opens no pull request, labels the issue `needs-human`, comments the ledger and keeps the
patch artifact.

## Not reused

The [elephant-goldfish-model](https://github.com/google/elephant-goldfish-model) project (Apache-2.0)
is a design and review plugin for interactive agent sessions. Its idea, a context-rich author
and fresh read-only reviewers, informed this design. No code from it is used and it is not a
runtime dependency.
