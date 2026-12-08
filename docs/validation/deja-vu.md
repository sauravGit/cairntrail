---
title: deja-vu engine
description: License, network behavior, interface and verified gaps of the reused transcript engine.
---

Repository: [vshulcz/deja-vu](https://github.com/vshulcz/deja-vu). Pinned release `v0.25.4`,
commit `36a2db727b002d12f023284a3e787bb66a602ae5`. Test fixtures copied from `main` at
`6e451931d529f866a609faa5f6f290e9aa52bd30` with attribution.

| Claim                                                                                                                                       | How verified                                                                                                 | Status                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| MIT license                                                                                                                                 | `LICENSE` at the pinned commit                                                                               | source-reviewed                                                                           |
| Release assets carry `checksums.txt` and a SLSA build provenance attestation                                                                | `gh attestation verify -R vshulcz/deja-vu` on both darwin assets; SHA-256 pinned in `scripts/fetch-deja.mjs` | verified on every fetch                                                                   |
| `DEJA_OFFLINE=1` and `DEJA_NO_UPDATE_NOTICE=1` disable network access and update checks                                                     | source at the pinned commit                                                                                  | source-reviewed; Cairntrail also runs it with a sandboxed `HOME` and `PATH=/usr/bin:/bin` |
| Stable machine interface: `--json` envelopes with `schema_version: 2` for `last`, `search`, `show`; `handoff <id> --to <harness>` to stdout | CLI source and docs                                                                                          | contract-tested (`parseEnvelope` rejects any other schema)                                |
| Exit codes: 0 ok, 1 no matches, 3 partial read error (indexing continued)                                                                   | source; observed in tests                                                                                    | fixture-tested                                                                            |
| Store roots are configurable (`DEJA_CLAUDE_ROOT`, `DEJA_COPILOT_CHAT_ROOTS`, `DEJA_INDEX_DIR`)                                              | source                                                                                                       | fixture-tested                                                                            |

## Gaps found, and how Cairntrail closes them

| Gap in the engine alone                                                             | Evidence            | Cairntrail's answer                                                   |
| ----------------------------------------------------------------------------------- | ------------------- | --------------------------------------------------------------------- |
| Packages are under `internal/`, so the engine cannot be imported as a library       | Go visibility rules | used as a pinned subprocess through its JSON surface                  |
| The session `project` field is basename-like, so two repositories named `app` merge | fixture test        | one isolated index per registered project, fed only admitted sessions |
| Symlinked transcript files are ignored                                              | fixture test        | mirror holds real files                                               |
| Deleted transcripts stay in its index                                               | fixture test        | the index is rebuilt whenever the mirror removes a file               |
| Its redaction missed `token=hunter2hunter2`                                         | fixture test        | Cairntrail redacts before the engine ever sees a byte                 |
| `wip` and `handoff` without an id key off the current directory                     | source              | Cairntrail always passes an explicit session id                       |

Alternatives evaluated: see [Design decisions](../../design-decisions/).
