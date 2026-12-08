---
title: Compatibility
description: Supported operating systems, agents, editors and formats, with the validation status of each.
---

Status levels, from weakest to strongest: **documented** (we describe it), **source-reviewed**
(checked against upstream docs or source at a pinned version), **fixture-tested** (automated
tests with synthetic or upstream fixtures), **live-verified** (observed with the real tool, see
[live acceptance](../live-acceptance/)). Nothing is marked live-verified from unit tests.

## Platforms

| Platform                | Status                | Notes                                                    |
| ----------------------- | --------------------- | -------------------------------------------------------- |
| macOS 26, Apple Silicon | fixture-tested        | CI `macos-26`                                            |
| macOS 15, Apple Silicon | fixture-tested        | CI `macos-15`                                            |
| macOS 26, Intel         | fixture-tested        | CI `macos-26-intel`, Rosetta guard asserts native x86_64 |
| macOS 15, Intel         | fixture-tested        | CI `macos-15-intel`                                      |
| Linux, Windows          | not supported in v0.1 | paths are OS-agnostic; no artifacts or CI yet            |

## Agents and editors

| Component                                               | Versions                             | Status                                                |
| ------------------------------------------------------- | ------------------------------------ | ----------------------------------------------------- |
| Claude Code transcripts (`~/.claude/projects/**.jsonl`) | current format                       | source-reviewed, fixture-tested                       |
| Claude Code project MCP (`.mcp.json`)                   | current                              | source-reviewed (docs)                                |
| Claude Code skill (`.claude/skills/*/SKILL.md`)         | current                              | source-reviewed (docs)                                |
| Copilot Chat sessions, JSONL (`chatSessions/*.jsonl`)   | VS Code 1.109+                       | source-reviewed (via deja-vu parser), fixture-tested  |
| Copilot Chat sessions, legacy JSON                      | before 1.109                         | fixture-tested                                        |
| VS Code extension host                                  | 1.101.0 (minimum) and current stable | fixture-tested (integration tests in a real VS Code)  |
| MCP server definition provider for Copilot Chat         | 1.101+                               | source-reviewed; live: pending                        |
| Copilot CLI                                             |                                      | not supported in v0.1                                 |
| Multi-root VS Code workspaces                           |                                      | quarantined by design                                 |
| Remote (SSH, containers, WSL) workspaces                |                                      | not supported; non-`file:` URIs yield no scope signal |

## Engine

| Component | Version                                  | Status                                                              |
| --------- | ---------------------------------------- | ------------------------------------------------------------------- |
| deja-vu   | 0.25.4 (commit `36a2db7`), JSON schema 2 | source-reviewed, checksum and attestation verified, contract-tested |

## Runtime

Node.js 26 or later. The CLI is a single bundled file with no runtime dependencies to install.
