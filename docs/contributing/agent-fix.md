---
title: Agent fix workflow
description: How the minor label turns an issue into a reviewed pull request, and what it will never do.
---

Labelling an issue `minor` starts a self-fixing pipeline. One model proposes a patch, a model
from a different family reviews the exact commit with fresh context, and only an approved
commit becomes a pull request. A person always reviews and merges. The workflow never merges
or approves.

```
label minor -> gate -> [ fixer -> verify -> reviewer -> decide ] x up to 3 -> publish PR
                                                                         \-> needs-human
```

## What each step does

- Gate: the labeler needs write access; the issue must be open, not a pull request, and not
  labelled `security`.
- Fixer (Claude, `claude-opus-5-5`): `contents: read`, only the Anthropic key, capped turns and
  budget. Its only output is a patch.
- Verify: no model and no secrets. Path policy, size caps (7 files, 300 lines by default),
  secret scan, apply, lint, typecheck, build, tests.
- Reviewer (Gemini, `gemini-4-carbon`): fresh context every round, read-only tools, only the
  Gemini key, JSON verdict validated against a published schema.
- Decide: approve only if the verdict is `approve`, no blocker or major finding is open, the
  verdict's `head_sha` equals the verified commit and verification passed.
- Publish: a GitHub App token pushes `agent/fix-<issue>` and opens a pull request labelled
  `agent-generated`, with minor findings listed in the description.
- After round 3 with an open blocker or major finding: no pull request, the issue gets
  `needs-human`, a ledger comment, and the patch stays as a run artifact.

## Controls

Configuration is `.github/agent-fix.yml`, validated against `schemas/agent-fix/config.schema.json`.
Cost controls: at most 3 rounds, 40 turns and 5 USD per Fixer run (configurable), one run per
issue, dedicated spend-capped keys.

## Read next

- [The pipeline: design, flow chart and replay](../agent-fix-pipeline/)
- [Setup checklist](../agent-fix-setup/) (what you must do once)
- [Threat model](../agent-fix-threat-model/)
- [Live verification](../agent-fix-live/) and [claims](../../claims/)
- [ADR 0009](../../adr/0009-agent-fix-rounds-and-separation/) and [ADR 0010](../../adr/0010-agent-fix-publisher-and-secrets/)

Code and issue text are sent to Anthropic and Google to run the agents.
