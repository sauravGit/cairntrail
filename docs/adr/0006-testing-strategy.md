---
title: "ADR 0006: Testing strategy and gates"
description: Why the coverage and mutation thresholds are set where they are.
---

Status: accepted, 2026-12-08.

See [Test strategy and gates](../../validation/testing/) for the suites. The gates:

- Coverage: 85% lines, functions and statements; 72% branches. The branch threshold
  excludes platform branches (Linux and Windows data directories) and filesystem-failure paths
  that macOS-only CI cannot reach without mocking the filesystem, which would test the mock.
- Mutation score: break below 70% on the policy and receipt modules, which are where a silent
  bug would leak one project's context into another or lose a publication.
- No feature is marked live-verified without a recorded live run.
