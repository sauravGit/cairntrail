---
title: The problem
description: Why switching between coding agents loses work, and what Cairntrail does about it.
---

You start a task in Claude Code in the terminal, then continue in GitHub Copilot Chat inside
VS Code (or the other way round). The second agent starts cold. It does not know:

- what you are trying to achieve;
- which design you settled on, and why;
- which approaches were tried and rejected;
- which commands failed, and with what exit code;
- what the next step was;
- which earlier conclusions no longer hold because a file has since changed.

You can paste a summary, but summaries drop the rationale and the dead ends, and nobody writes
them consistently. Existing transcript search tools help you find old conversations, but they
answer "what was said" rather than "what does the next agent need to know right now", and most
index everything on the machine, so a search for `auth` in one repository can return results
from another.

## What Cairntrail does

Cairntrail gives each registered project a small, append-only **continuity ledger**. Agents
publish structured items into it through MCP (decisions with rationale, rejected approaches,
failed commands, next steps, evidence). When the other agent refreshes, it **acquires** every
item published since its last refresh, with a receipt, together with exact evidence from both
agents' sanitized transcripts.

Three properties make this trustworthy rather than merely convenient:

1. **Happens-before.** If agent A's publish returned before agent B's refresh started, B sees
   it. Receipts record exactly which revisions each consumer has seen, so an already-open
   conversation can be told precisely what it missed.
2. **Hard project scope.** Only explicitly registered project roots are projects. A folder of
   projects is never a project, two repositories with the same name stay separate, and a session
   whose scope is ambiguous is quarantined rather than guessed. A search that finds nothing
   returns nothing; it never falls back to other projects.
3. **Inspectable.** A loopback web monitor shows what was read, what was admitted or rejected
   and why, what was returned to which agent, and when.

Summaries are derived views. Cairntrail keeps the detailed, sanitized evidence and links every
summary item back to it.
