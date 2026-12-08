---
title: Test strategy and gates
description: Coverage gate, mutation testing, property-based tests, contract tests and end-to-end tests.
---

- **Unit and integration tests** (Vitest) run on four macOS runners, arm64 and Intel, oldest
  and newest. Fixtures are synthetic, plus upstream deja-vu fixtures for format contracts. No
  personal transcripts are used anywhere.
- **Property-based tests** (fast-check) for the admission policy: for any generated set of
  projects and signals, a session is admitted if and only if every signal lies in the target.
- **Mutation testing** (Stryker) on the policy and receipt modules (`admission.ts`,
  `projects.ts`, `ledger.ts`, `paths.ts`). The build breaks below a 70% mutation score.
  Measured on 2026-12-08: admission 96.1%, ledger 81.7%, total 74.5%. Surviving mutants in
  `paths.ts` are mostly Linux and Windows branches that macOS-only CI cannot reach.
- **Coverage gate**: 85% lines, functions and statements; 72% branches. The branch threshold
  is lower because platform branches for Linux and Windows data directories, and error paths
  that require a failing filesystem, are not reachable on macOS CI. Measured on 2026-12-08:
  90.1% lines, 75.4% branches.
- **Contract tests** parse upstream fixtures through the engine and fail loudly if its JSON
  schema version or a source format changes; a format-drift issue template exists for reports.
- **VS Code extension tests** run in a real VS Code, at the minimum supported version (1.101.0)
  and current stable, with a registered and an unregistered workspace.
- **Installer tests** run the real `install.sh` and `uninstall.sh` against release tarballs in a
  throwaway `HOME`: dry run changes nothing, checksum and attestation failures refuse, a
  reinstall is idempotent, uninstall restores byte-identical files and keeps files the user
  changed since install.
- **End-to-end** (Playwright): the monitor and the docs site in light and dark themes, with
  automated contrast checks.
