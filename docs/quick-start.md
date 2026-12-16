---
title: Quick start
description: Install Cairntrail on macOS, register one project and hand off between Claude Code and Copilot Chat.
---

## Requirements

- macOS 15 or later, Apple Silicon or Intel (native, not Rosetta).
- Node.js 26 or later on `PATH` for Homebrew and `install.sh`. The VS Code extension needs no Node.
- Optional: the GitHub CLI (`gh`) to verify build provenance. Without it the installer refuses
  unless you pass `--allow-unsigned` (the SHA-256 checksum is always verified).
- Claude Code and/or VS Code 1.101 or later with GitHub Copilot Chat.

## 1. Install

### VS Code (simplest)

Install **Cairntrail** from the VS Code Marketplace, or from Open VSX in VSCodium and other
editors. The extension carries its own command and engine, so there is nothing else to install.
If VS Code asks you to restart or reload, do it once.

Open a project folder. Cairntrail asks **Set up Cairntrail for this folder?** with Set up, Not
now and Never for this folder. Nothing is registered or written until you click Set up. Then:

- Click the **Cairntrail** status bar item for a menu: **Open monitor** (opens inside VS Code),
  **Refresh context**, **Copy refresh prompt**, **Set up Claude Code for this project**.
- The Cairntrail sidebar has **Open monitor** and **Refresh** buttons.
- **Set up Claude Code for this project** shows the change, saves a backup of `.mcp.json`, keeps
  your other servers, and adds the refresh skill. Restart Claude Code in the folder afterwards.

### Preview, then install from a terminal (60 seconds)

```sh
curl -fsSLO https://github.com/sauravGit/cairntrail/releases/latest/download/install.sh
less install.sh                                         # read it; it is short
bash install.sh --project ~/code/my-app --dry-run       # prints every change and the diff
bash install.sh --project ~/code/my-app
```

The installer never pipes to a shell, and it asks before it:

- writes `.mcp.json` and `.claude/skills/cairntrail-refresh/SKILL.md` in **that project**;
- installs the VS Code extension.

It registers only the project you name. If your projects live in one folder, mark that
folder as never-a-project with `--deny ~/code`.

### Homebrew

```sh
brew tap sauravGit/tap
brew trust sauravGit/tap        # Homebrew refuses third-party taps until you trust them
brew install cairntrail
cairntrail project add ~/code/my-app
```

Homebrew installs the command only. It registers nothing and does not touch Claude Code or VS
Code. Use `install.sh` above when you want it to configure them for a project, with backups and
a dry run.

## 2. Work in Claude Code

```sh
cd ~/code/my-app && claude
```

Approve the `cairntrail` project MCP server when Claude Code asks. While you work, ask Claude
to record what matters:

> Publish a Cairntrail decision: use a token bucket limiter, because clients are bursty.
> Cite `src/limiter.ts`.

## 3. Continue in Copilot Chat

Open the same folder in VS Code (a single-folder, trusted workspace). The status bar shows
`Cairntrail: my-app · rev N`. Run **Cairntrail: Refresh context**, or type in Copilot Chat:

> Use the cairntrail_refresh tool to load this project's continuity context, then continue
> from the handoff it returns.

Copilot receives the decision, its rationale, and everything else published since its last
refresh, with a receipt.

## 4. Look inside

```sh
cairntrail status      # coverage, freshness, ledger head, each agent's revision
cairntrail monitor     # opens a loopback web UI with a one-time token
```

## Uninstall

<!-- x-release-please-start-version -->

```sh
bash ~/.local/lib/cairntrail/0.4.1/uninstall.sh --dry-run   # what it would restore
bash ~/.local/lib/cairntrail/0.4.1/uninstall.sh             # restore configs byte for byte
bash ~/.local/lib/cairntrail/0.4.1/uninstall.sh --purge     # also delete derived data
```

<!-- x-release-please-end -->

Uninstall restores every file it modified from its backup, after checking that the file has not
changed since install. If you edited it since, it keeps your version and tells you.
Your original transcripts are never modified.
