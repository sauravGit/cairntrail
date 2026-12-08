---
title: "ADR 0008: release-please for releases"
description: How versions, changelogs and release artifacts are produced.
---

Status: accepted, 2026-12-08.

release-please (17.12.0, via `googleapis/release-please-action`) reads Conventional Commits,
opens a release PR with the version bump and changelog, and tags on merge. changesets was
considered; it suits multi-package publishing with per-package intent files, but Cairntrail
releases one product version across CLI, extension and installer, which release-please handles
with less ceremony.

After a tag, the release workflow builds arm64 and x86_64 artifacts on their own architectures,
attests build provenance, publishes `checksums.txt`, the `.vsix`, the Homebrew formula and the
npm package. Each publish step runs in a GitHub environment that requires manual approval.
