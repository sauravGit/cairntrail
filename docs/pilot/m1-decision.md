---
title: Milestone 1 decision
description: The smallest open-source stack for switching between Claude Code and Copilot Chat on one registered project, the evidence behind it, and what is left.
---

## Decision

**Adopt deja-vu alone, unchanged (pinned 0.25.4), as the transcript engine behind
Cairntrail's own project-scope layer. Do not adopt Handoff-CLI, Letta trajectory or Memport.
Contribute one upstream change to deja-vu.**

- deja-vu is the only candidate that reads both clients' native transcripts and recovered an
  unannounced switch in both directions without anyone saving anything (synthetic S2, both
  directions). It cannot enforce project scope: its single MCP tool `deja` searches
  "past sessions across every AI coding tool on this machine" and takes the project as a
  caller label. Its MCP server is therefore never exposed; Cairntrail runs it as a pinned
  subprocess against a per-project mirror of admitted sessions only.
- Handoff-CLI closes no gap that Cairntrail's ledger does not already close (S1 and S3 pass
  for both), and its scope model fails S4: the project key is the normalized origin remote,
  so two checkouts share memory; `~/code` is accepted as a project root; any caller-supplied
  `project_path` is read. Combining it would add a second store with a weaker boundary.
- Letta trajectory has no VS Code Copilot Chat adapter (its `copilot-cli` adapter reads the
  Copilot CLI event export, which is not evidence of Copilot Chat support), and no
  normalization gap remains after deja-vu, so it is not needed.
- Memport is reference only (adapters: Claude Code, Codex, Cursor).

Upstream change for deja-vu: `deja handoff` prefers a `remember` note (a pseudo-session of
harness `deja`) over newer real sessions, so a plain handoff after an unannounced switch
returned the stale note (synthetic S2: 0/4; `handoff --harness <from>`: 4/4). Proposed fix:
exclude harness `deja` from handoff candidates unless asked for, or rank by recency first.

## Evidence

Full tables: [Milestone 1 results](m1-results.md) (generated from `pilot/m1/results/*.json`).

| candidate | synthetic (arm64) | live Claude Code (arm64) | scope (S4) |
| --- | --- | --- | --- |
| Handoff-CLI 0.3.3 | 5 pass / 9 fail | S1 4/4, S2 checkpoint written by the agent, 4/4 recovered | fails: unregistered repo persisted, parent folder accepted, clones share memory, caller path read |
| deja-vu 0.25.4 | 7 / 5 | not run live on its own (its MCP tool is unrestricted) | fails: indexes everything, returns other repos, caller label read |
| Cairntrail 0.1.2 + deja-vu | 12 / 2 | S1 4/4 saved, context 4/4; S2 context 4/4 from transcript evidence; S3 open receiver updated, returned, flagged, reported; S4 not persisted, not returned | passes, including zero-result search |

One deja-vu observation varies between runs: whether `recall` finds a fact added after the
last index without an explicit `deja index` (seen both true and false; after `deja index` it
is always found). Cairntrail indexes on every refresh, so it does not depend on this.

The two Cairntrail synthetic failures are both "S2 automatic checkpoint written": Cairntrail
writes nothing by itself. Live, the agent sometimes publishes on its own following the MCP
server's instructions (first full run: ledger 6 -> 9, all three items carrying the switch's
codes; final run: 6 -> 6). Handoff-CLI's live S2 checkpoint has the same source: the agent
called `memory_save` after reading Handoff's MCP instructions and session-start context
(event order: session-start context, Write, memory_save, Stop hook); its Stop hook never
writes. Neither tool captures a checkpoint automatically. Where nothing was saved,
Cairntrail's receiver context carried all four facts as `[transcript evidence]`.

Copilot Chat as a live client is **PENDING**: it needs a person to approve the workspace MCP
server and each tool call. The kit and exact prompts are in
[Milestone 1 live prompts](m1-live-prompts.md); no mock stands in for those rows.

## Architectures

| | Apple Silicon (arm64) | Intel (x86_64) |
| --- | --- | --- |
| Synthetic experiment | run natively, M4, macOS 26.6.2 | unverified (no Intel machine) |
| Live Claude Code | run natively | unverified |
| Cairntrail fixture tests | native (local and CI) | native on CI `macos-15-intel` and `macos-26-intel`; pilot scripts not run there |
| Homebrew formula | `brew audit --strict --new --online`, install and `brew test` pass | `else` branch audited only |

## Revisions tested

| project | revision | license |
| --- | --- | --- |
| Handoff-CLI (kdev1966/Handoff-CLI) | v0.3.3, f02f4443323b9533781bc76f2c52d2e82daf00d6 (deps: mcp 2.3.0, rich 15.0.0) | MIT |
| deja-vu (vshulcz/deja-vu) | 0.25.4 release binaries, commit 36a2db7 (latest upstream at review: v0.25.5) | MIT |
| Letta trajectory (letta-ai/trajectory) | v0.5.0, f80a5f11a9760a45aea2bc971c95538e41811ea7 (source review only) | Apache-2.0 |
| Memport (TamTunnel/memport) | 5440dc0a59cf0069ff000fbe484e63014f92dad8 (reference only) | Apache-2.0 |
| Claude Code | 2.1.339 | - |
| Cairntrail | 0.1.2 plus this milestone's changes | Apache-2.0 |

Only deja-vu is redistributed. Handoff-CLI ran from a throwaway virtual environment outside
the repository; trajectory and Memport were cloned for reading. Repository review is not
distribution clearance: the per-artifact inventory is below.

## What worked unchanged

- deja-vu's parsing of Claude Code and Copilot Chat transcripts, its index, search and
  engine-side redaction, behind Cairntrail's admission and mirror.
- Handoff-CLI's deliberate handoff (S1) and history (S3), and its pattern of getting agents
  to save through MCP instructions and session-start context.
- Claude Code headless with `--strict-mcp-config --mcp-config` and `--setting-sources
  project`: the whole live phase ran without editing any user configuration.

## What Cairn changed or still needs to build

Changed in this milestone:

- `cairntrail inspect [--consumer ID] [--json]`: the active project, ledger head and index
  freshness, every record labelled `saved checkpoint` or `transcript evidence` with its
  agent, rationale and state, the last refresh per consumer, and the exact context a
  consumer was given (with the reminder that returned is not the same as used).
- Handoff sections are labelled `[saved checkpoint]` or `[transcript evidence]`.
- Privacy fix found by the live run: real Claude Code transcripts carry client records
  (`attachment` entries with the signed-in account email, organization id and the full
  system prompt; request shapes; hook summaries). The mirror now keeps only conversation
  records (`user`, `assistant`, `summary`) for Claude Code files. Verified: none of those
  records reach Cairntrail's data in the final live run.
- Stale lock breaking now serializes breakers on an exclusive side file and deletes only the
  lock it judged stale.

Still needed:

1. The live Copilot Chat rows (P1 to P6).
2. A decision on automatic checkpoints: either accept transcript evidence as the S2 path
   (current behaviour) or add an explicit end-of-session publish prompt, as Handoff-CLI's
   session-start context does.
3. Native Intel runs of the pilot scripts.
4. The deja-vu upstream change above.

## Smallest next step

Run the Copilot Chat kit: `docs/pilot/m1-live-prompts.md`, about 20 minutes with a person
at VS Code, then `node pilot/m1/live-copilot.mjs check` and `node pilot/m1/report.mjs`. The
outcome decides item 2.

## Distribution readiness (audit only, nothing published)

| artifact | contents | third-party code | license and notices | checks |
| --- | --- | --- | --- | --- |
| `cairntrail-<v>-darwin-<arch>.tar.gz` | CLI bundle, static UI, installer, deja-vu binary, VSIX | deja-vu (MIT) plus 8 npm packages (MIT, BSD-3-Clause, ISC) bundled into `lib/cairntrail.mjs` | `LICENSE`, `THIRD_PARTY_NOTICES.md` (generated from the bundle, with license texts), `vendor/DEJA-VU-LICENSE` | installer tests; SPDX SBOM published with the release |
| `cairntrail-vscode-<v>.vsix` | `dist/extension.js`, icon, readme, license | none (imports only `vscode` and Node built-ins) | `LICENSE.txt` | `vsce package` clean; manifest now has `bugs` and `homepage` links |
| Homebrew formula | URL and sha256 per architecture | none beyond the tarball | `license "Apache-2.0"` | fixed: `url`/`sha256` were inside `on_arm`/`on_intel`, which `brew audit` rejects; now audit-clean, installs and passes `brew test` |

Before the first publish, outside this repository:

- VS Code Marketplace: create the publisher `cairntrail` and a `VSCE_PAT` secret.
- Open VSX: claim the `cairntrail` namespace and add `OVSX_PAT`.
- Homebrew: the `sauravGit/homebrew-tap` repository and `HOMEBREW_TAP_TOKEN`.
- Set `RELEASE_APPROVED_TAG` for the specific release being approved.

NOTE: v0.1.2's published `cairntrail.rb` asset has the formula defect; the next release
regenerates it. Nothing was pushed to a tap.
