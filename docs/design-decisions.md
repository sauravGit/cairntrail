---
title: Design decisions and evaluation
description: The problem, the alternatives considered, the tradeoffs made and the measured results.
---

## The problem, precisely

Two coding agents, Claude Code in a terminal and GitHub Copilot Chat in VS Code, work on the
same repository at different times. Each keeps its own transcript in its own format, in its own
place. Neither can read the other's. The goal is that the receiving agent recovers the objective,
decisions with rationale, rejected approaches, failed commands, next steps, evidence, and what
changed since it last looked, and that a person can inspect all of it.

Two constraints shaped everything else:

1. **Context must never cross projects.** A developer's `~/code` holds many repositories, some
   with the same name. Leaking one client's context into another's session is worse than
   returning nothing.
2. **Claims must be checkable.** A summary that says "we chose X" is only useful if the next
   agent can see why, and can tell when it stopped being true.

## Alternatives considered

| Approach                                                                     | Why not (alone)                                                                                             |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Paste a summary by hand                                                      | inconsistent, drops rationale and dead ends, no record of what the other agent saw                          |
| A shared `NOTES.md` in the repo                                              | no receipts, so an open conversation cannot know what is new; easy to commit by accident; no evidence links |
| Transcript search (deja-vu alone)                                            | answers "what was said", not "what does the next agent need"; global index merges same-named repos          |
| Session capture platforms (seshi)                                            | hook-based capture and optional cloud storage; no Copilot Chat support                                      |
| Normalization library (trajectory)                                           | strong format coverage, but no Copilot Chat and no continuity layer                                         |
| Agent hooks that inject context automatically                                | silently changes open conversations; no verifiable Copilot Chat equivalent                                  |
| A general-purpose agent memory layer (an earlier private experiment, closed) | evaluated at summary level only; see below                                                                  |

Details and sources: [ADR 0001](../adr/0001-reuse-deja-vu/), [ADR 0007](../adr/0007-explicit-refresh/).

### Earlier experiment

Before Cairntrail, a general-purpose agent memory experiment was evaluated and closed. No data
from it is used here.

:::caution[Author to complete]
Add a two or three sentence summary of what that experiment tried and why it was closed. Keep it
at summary level, with no private data.
:::

## Key tradeoffs

- **Reuse over rebuild.** The transcript engine is reused (deja-vu, MIT) and wrapped, not
  forked. The price is closing its gaps from outside: a sanitized per-project mirror instead of
  a shared index ([ADR 0003](../adr/0003-sanitized-mirror/)).
- **Structured publishes plus raw evidence.** Agents publish small typed items; summaries are
  derived views, and the sanitized transcripts stay available as evidence. This follows the
  "keep detailed evidence, derive summaries" lesson: summaries lose information that a later
  reader turns out to need.
- **Receipts over timestamps.** Each consumer's acquired revision makes "what changed since you
  last looked" exact, and is what makes the already-open-conversation case work.
- **Quarantine over guessing.** A session that touches two projects is held back and counted,
  not split or assigned by heuristic.
- **Explicit refresh over automation.** Slightly more friction, no silent context changes, and
  no context sent to a model provider unless someone asked for it.
- **macOS first.** Two architectures tested natively beats three operating systems tested
  shallowly.

## Measured results

| Measure                                                                          | Result                | Date                                       |
| -------------------------------------------------------------------------------- | --------------------- | ------------------------------------------ |
| Automated tests (four macOS runners, arm64 and Intel)                            | 67 passing            | 2026-12-08                                 |
| Line / branch coverage                                                           | 90.1% / 75.4%         | 2026-12-08                                 |
| Mutation score: admission policy / ledger / total gated modules                  | 96.1% / 81.7% / 74.5% | 2026-12-08                                 |
| VS Code versions tested                                                          | 1.101.0 and stable    | 2026-12-08                                 |
| Installer: dry run changes zero bytes; uninstall restores byte-identical configs | passing               | 2026-12-08                                 |
| Live switch scenarios (4)                                                        | pending               | see [live acceptance](../live-acceptance/) |

Live results are recorded only from real runs. Until then this page says pending.
