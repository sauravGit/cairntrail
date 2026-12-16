---
title: The self-fixing pipeline
description: Design, flow and a replay of the agent-fix pipeline that turns a minor issue into a reviewed pull request.
---

A maintainer labels a small issue `minor`. One model proposes a fix, a model from a different
family reviews it, and only a commit the Reviewer approved becomes a pull request. A person
still reviews and merges. The pipeline never merges and never approves.

## See it work

![Terminal replay of the pipeline: a gate check, round 1 with a blocking finding, round 2 approved and published, a protected-path rejection and an unavailable Reviewer failing closed](../assets/agent-fix-demo.gif)

IMPORTANT: this is a **replay, not a live run**. It runs the pipeline's real trusted code (gate,
path policy, decision and next-step logic) on **mocked** model outputs, so it shows the decision
rules exactly, but no model was called. A real end-to-end run has not been recorded yet; the
[live verification guide](../agent-fix-live/) says how, and [claims](../../claims/) tracks it.
Reproduce the replay with `node scripts/agent-fix/demo/demo.mjs`.

## Flow

```mermaid
flowchart TB
  L[Maintainer labels issue minor] --> G{Gate}
  G -- "no write access, security label,<br/>pull request, closed" --> X1[Stop, comment why]
  G -- allowed --> F
  subgraph R [Round 1 to 3, same reusable workflow]
    direction TB
    F[Fixer: Claude<br/>contents read, Anthropic key only<br/>output is a patch] --> P{Path policy<br/>size caps, secret scan}
    P -- violation --> X2[Reject: no review, no PR]
    P -- ok --> V[Verify: no model, no secrets<br/>lint, typecheck, build, test]
    V --> RV[Reviewer: Gemini, fresh context<br/>read-only tools, Gemini key only<br/>JSON verdict]
    RV --> D{Decide}
  end
  D -- "approve, no open blocker or major,<br/>head_sha matches, verify passed" --> PUB[Publisher: GitHub App token<br/>re-check policy, reproduce commit SHA<br/>push agent/fix-N, open PR]
  D -- "changes requested, rounds left" --> F
  D -- "round 3 and still open blocker or major" --> NH[needs-human label<br/>ledger comment, patch kept]
  D -- "Reviewer unavailable, malformed or<br/>stale verdict" --> FC[Fail closed: needs-human]
  PUB --> H[Human reviews and merges]
```

## Design in one page

- **Two model families.** The configuration refuses a Reviewer from the Fixer's family, the same
  model, or an id that does not match its family. No fallback exists. See
  [ADR 0009](../../adr/0009-agent-fix-rounds-and-separation/).
- **Goldfish Reviewer.** Fresh context every round. It sees the fenced issue, the diff, the
  verify summary, its own earlier findings and only id-keyed, capped answers to them, never the
  Fixer's reasoning. Only the Reviewer can resolve a finding.
- **Separate trust zones.** The Fixer cannot push. Verify and decide hold no secrets. One job
  holds each key. Only the publisher holds the GitHub App token, and it must reproduce the
  approved commit SHA byte for byte. See [ADR 0010](../../adr/0010-agent-fix-publisher-and-secrets/).
- **Policy is code the patch cannot touch.** Protected paths (workflows, release config,
  lockfiles, the pipeline's own scripts and schemas) are a hard-coded floor that the config can
  extend but not shrink; trusted scripts always run from the base commit.
- **Bounded cost.** At most 3 rounds, 7 files, 300 changed lines, 40 turns and 5 USD per Fixer
  run by default, one run per issue, spend-capped dedicated keys.
- **Auditable.** Every run produces a secret-scrubbed JSON ledger and an issue comment.

## Where to go next

[Setup checklist](../agent-fix-setup/) (your one-time steps) | [Threat model](../agent-fix-threat-model/)
| [Configuration and controls](../agent-fix/) | [Claims and their status](../../claims/)
