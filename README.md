<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo-dark.svg">
    <img src="brand/logo-light.svg" width="300" alt="Cairntrail">
  </picture>
</p>

<p align="center"><b>Leave a trail for the next agent.</b><br>
Switch between Claude Code and GitHub Copilot Chat without losing decisions, dead ends or next steps.<br>
<sub>Cross-agent continuity with happens-before semantics. Local only. One project at a time.</sub></p>

<p align="center">
  <a href="https://github.com/sauravGit/cairntrail/actions/workflows/ci.yml"><img src="https://github.com/sauravGit/cairntrail/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="https://github.com/sauravGit/cairntrail/releases"><img src="https://img.shields.io/github/v/release/sauravGit/cairntrail?include_prereleases" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-1F6F5F" alt="Apache-2.0"></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/sauravGit/cairntrail"><img src="https://api.scorecard.dev/projects/github.com/sauravGit/cairntrail/badge" alt="OpenSSF Scorecard"></a>
  <a href="https://github.com/sauravGit/cairntrail/releases"><img src="https://img.shields.io/github/downloads/sauravGit/cairntrail/total" alt="Downloads"></a>
</p>

<p align="center">
  <a href="https://sauravgit.github.io/cairntrail/">Website</a> ·
  <a href="https://sauravgit.github.io/cairntrail/docs/quick-start/">Quick start</a> ·
  <a href="https://sauravgit.github.io/cairntrail/docs/spec/continuity-profile-v0-1/">Spec</a> ·
  <a href="https://sauravgit.github.io/cairntrail/docs/validation/">Validation</a>
</p>

<!-- Demo: recorded on a synthetic project during live acceptance; see docs/live-acceptance.md. -->
<p align="center"><img src="brand/demo.gif" width="760" alt="Claude Code publishes a decision, a rejected approach and a failed command; Copilot Chat refreshes and receives them with a receipt"></p>

## Quickstart (macOS)

**VS Code.** Install **Cairntrail** from the VS Code Marketplace (or Open VSX for VSCodium and
other editors). It bundles everything it needs: no installer, no Node. Open a project, click
**Set up** when asked, then click the Cairntrail status bar item for **Open monitor**,
**Refresh context** and **Set up Claude Code for this project**.

**Terminal.** With Homebrew (recent Homebrew refuses third-party taps until you trust them):

```sh
brew tap sauravGit/tap
brew trust sauravGit/tap
brew install cairntrail
cairntrail project add ~/code/my-app
cairntrail monitor
```

Or with the reversible installer, which previews every change first:

```sh
curl -fsSLO https://github.com/sauravGit/cairntrail/releases/latest/download/install.sh
bash install.sh --project ~/code/my-app --dry-run   # prints every change and the exact diff
bash install.sh --project ~/code/my-app             # asks before touching Claude Code or VS Code
```

Then, in Claude Code: _"Publish a Cairntrail decision: use a token bucket, because clients are bursty."_
In VS Code, run **Cairntrail: Refresh context**. Copilot Chat gets the decision, its rationale and
everything else since its last refresh, with a receipt.

<!-- x-release-please-start-version -->

The extension needs no Node; Homebrew and `install.sh` need Node.js 26+. macOS 15+ (Apple Silicon or Intel). Uninstall restores your configs byte
for byte: `bash ~/.local/lib/cairntrail/0.4.1/uninstall.sh`.

<!-- x-release-please-end -->

## Why Cairntrail

|                                                     | Paste a summary | Shared `NOTES.md` | Transcript search |        **Cairntrail**         |
| --------------------------------------------------- | :-------------: | :---------------: | :---------------: | :---------------------------: |
| Decisions **with rationale**                        |    sometimes    |     sometimes     |      buried       |          yes, typed           |
| Rejected approaches and failed commands             |     rarely      |      rarely       |      buried       |     yes, with exit codes      |
| "What changed since this conversation last looked"  |       no        |        no         |        no         |    yes, per-agent receipts    |
| Flags conclusions invalidated by later file changes |       no        |        no         |        no         |       yes, by file hash       |
| Never mixes two repos with the same name            |       n/a       |        yes        |     often not     | yes, enforced before indexing |
| Exact evidence from both agents' transcripts        |       no        |        no         |        yes        |   yes, sanitized and scoped   |
| Inspectable by a human                              |       yes       |        yes        |      partly       |     yes, loopback monitor     |

## How it works

```mermaid
flowchart LR
  CC[Claude Code transcripts] --> AD[Adapters]
  CP[Copilot Chat sessions] --> AD
  AD --> PO{Admission policy}
  PO -- admitted --> MI[Sanitized mirror<br/>one per project]
  PO -- mixed or ambiguous --> QU[Quarantined, counted]
  MI --> EN[deja-vu engine<br/>isolated index]
  LE[(Ledger<br/>hash chain + receipts)] --> HO[Handoff]
  EN --> HO
  HO --> MCP[MCP server<br/>fixed to one project]
  MCP <--> A1[Claude Code]
  MCP <--> A2[Copilot Chat]
  HO --> MO[Loopback monitor]
```

Agents **publish** typed items (decision, rejected, failed_command, next_step, evidence) through
MCP. A **refresh** acquires everything since that agent's last receipt and adds exact evidence
from both transcripts. [Read more](https://sauravgit.github.io/cairntrail/docs/how-it-works/).

## Features

- **Hard project scope.** Only explicitly registered roots. A folder of projects is never a
  project, same-named repos stay separate, ambiguous sessions are quarantined, and an empty
  search never falls back to another project.
- **Happens-before.** A publish that returned before a refresh started is always in that refresh.
- **Receipts** for every publish and acquire, per agent, so an already-open conversation is
  told exactly what it missed.
- **Stale-claim detection** and **supersedes**.
- **Redaction before indexing**, and again in the UI, logs and handoffs.
- **Monitor** on 127.0.0.1 with Host, Origin, token, CSRF and CSP defenses: coverage,
  admitted/rejected/quarantined counts with reasons, timeline by agent, scoped search, receipts,
  consumer revisions, parser warnings, and "context returned" kept separate from "agent used it".
- **VS Code extension**: MCP registration for Copilot Chat, status bar, refresh and monitor
  commands, sidebar.
- **Reversible installer**: checksums and build provenance verified, dry run, hashed backups,
  exact restore. No daemon, launch agent, telemetry or cloud service.

## Compatibility

|                                                            | Status                                                |
| ---------------------------------------------------------- | ----------------------------------------------------- |
| macOS 15 and 26, Apple Silicon                             | tested in CI                                          |
| macOS 15 and 26, Intel (native, not Rosetta)               | tested in CI                                          |
| Claude Code (CLI): transcripts, project `.mcp.json`, skill | source-reviewed, fixture-tested; live: pending        |
| VS Code 1.101+ with Copilot Chat                           | extension tested on 1.101.0 and stable; live: pending |
| Copilot CLI, Linux, Windows                                | not in v0.1                                           |

Every claim and its evidence: [validation](https://sauravgit.github.io/cairntrail/docs/validation/).

## Privacy

Cairntrail reads transcripts on your Mac, never uploads them, and has no telemetry. **The
context it returns to Claude Code or Copilot Chat is sent by those tools to their model
providers.** Register only projects whose context you are willing to share with them.
[Security and privacy](https://sauravgit.github.io/cairntrail/docs/security/).

## Documentation

[sauravgit.github.io/cairntrail](https://sauravgit.github.io/cairntrail/): problem, how it
works, quick start, architecture, [continuity profile v0.1](docs/spec/continuity-profile-v0.1.md),
security, compatibility, validation, [design decisions](docs/design-decisions.md), roadmap, FAQ.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Conventional Commits, tests for every change, no
personal transcripts in fixtures. Security issues: [SECURITY.md](SECURITY.md).

Built on [deja-vu](https://github.com/vshulcz/deja-vu) (MIT) as its transcript engine. Third-party
notices: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Not affiliated with Anthropic, GitHub
or Microsoft.

### Self-fixing issues (optional, maintainers)

A maintainer can label a small issue `minor`. A Claude Fixer proposes a patch, a Gemini
Reviewer from a different model family reviews the exact commit with fresh context, and only an
approved commit becomes a pull request that a person reviews and merges. Off until you add API
keys and a GitHub App; see [the pipeline page](docs/contributing/agent-fix-pipeline.md) (design, flow chart and a replay) and the
[setup checklist](docs/contributing/agent-fix-setup.md).

## Star history

<a href="https://star-history.com/#sauravGit/cairntrail&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=sauravGit/cairntrail&type=Date&theme=dark">
    <img alt="Star history" src="https://api.star-history.com/svg?repos=sauravGit/cairntrail&type=Date" width="600">
  </picture>
</a>

## License

[Apache-2.0](LICENSE)
