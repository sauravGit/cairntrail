---
title: Claude Code
description: Sources for every Claude Code behavior Cairntrail relies on.
---

Checked against the official Claude Code documentation on 2026-12-08.

| Claim                                                                                                                                                     | Source                                           | Status                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Transcripts are JSONL files at `~/.claude/projects/<encoded-project-path>/<session-id>.jsonl`; `CLAUDE_CONFIG_DIR` relocates `~/.claude`                  | Claude Code docs: data usage and settings        | source-reviewed, fixture-tested                                                    |
| Each record carries the session's working directory in `cwd`                                                                                              | deja-vu 0.25.4 Claude parser; synthetic fixtures | source-reviewed, fixture-tested                                                    |
| Transcripts are deleted after `cleanupPeriodDays`, default 30                                                                                             | Claude Code settings docs                        | source-reviewed; Cairntrail keeps sanitized evidence for 180 days (fixture-tested) |
| Project-scoped MCP servers are declared in `.mcp.json` at the project root as `{"mcpServers": {name: {command, args, env}}}`; omitting `type` means stdio | Claude Code MCP docs                             | source-reviewed; installer fixture-tested                                          |
| Claude Code asks the user to approve project-scoped servers before first use (`claude mcp reset-project-choices` resets)                                  | Claude Code MCP docs                             | source-reviewed                                                                    |
| Custom commands and skills: `.claude/skills/<name>/SKILL.md` with `name` and `description` frontmatter; invocable as `/<name>`                            | Claude Code skills docs                          | source-reviewed; frontmatter shape fixture-tested                                  |
| `SessionStart` hooks can add context via `hookSpecificOutput.additionalContext`                                                                           | Claude Code hooks docs                           | source-reviewed; **not used in v0.1** (see ADR 0007)                               |
| Claude Code calls `cairntrail_refresh` and `cairntrail_publish` when asked, and uses the result                                                           |                                                  | live: pending                                                                      |
