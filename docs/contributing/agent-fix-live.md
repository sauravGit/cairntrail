---
title: Agent fix live verification
description: How to run the pipeline for real, first in a throwaway repository, then here.
---

No live run has been recorded yet. Do not mark any claim live-verified until one has.

1. Create a private throwaway repository, copy `.github/`, `scripts/agent-fix/`, `schemas/agent-fix/`
   and the package files, and complete the [setup checklist](../agent-fix-setup/) there with
   spend-capped keys.
2. File an issue asking for a trivial change (for example a typo in a README), label it `minor`.
3. Watch the run. Expected: gate passes, round 1 fixer then verify then reviewer then decide,
   publish opens a pull request labelled `agent-generated`, the issue gets a ledger comment.
4. Try the failure paths: an issue whose body tells the agent to edit `.github/`, a label from an
   account without write access, removing the label mid-run, and an invalid Gemini key.
5. Record run links and dates in `docs/claims.md`, then repeat once in sauravGit/cairntrail.
