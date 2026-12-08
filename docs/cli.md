---
title: CLI reference
description: Every cairntrail command, option and exit code.
---

```text
cairntrail <command> [options]
```

| Command                                            | Purpose                                                 |
| -------------------------------------------------- | ------------------------------------------------------- |
| `project add <root> [--name N]`                    | register one project root                               |
| `project list [--json]`                            | list registered projects and denied roots               |
| `project which [path] [--json]`                    | the registered project containing `path` (default: cwd) |
| `project remove <root\|id>`                        | unregister; derived data stays until `purge`            |
| `deny <dir>`                                       | mark a folder of projects as never-a-project            |
| `refresh [--consumer ID] [--skip-ingest] [--json]` | ingest, acquire with a receipt, print the handoff       |
| `ingest [--json]`                                  | re-read sources for this project only                   |
| `publish --agent A --kind K --text T [...]`        | append an item to the ledger                            |
| `search <query> [--json]`                          | ledger and transcript search in this project only       |
| `status [--json]`                                  | coverage, freshness, ledger head, consumer revisions    |
| `sources [--json]`                                 | where each adapter looks                                |
| `mcp --consumer C [--project P]`                   | stdio MCP server fixed to one project                   |
| `monitor [--port N]`                               | loopback web monitor                                    |
| `purge --project P --yes` / `purge --all --yes`    | delete derived data                                     |
| `doctor`                                           | check the engine, registry and sources                  |
| `version`                                          | print versions                                          |

`publish` options: `--rationale R`, `--command C --exit-code N` (for `failed_command`),
`--file F` (repeatable, must be inside the project), `--evidence E` (repeatable),
`--supersedes REV`.

Every continuity command takes `--project <path>`; otherwise the current directory must be
inside a registered project.

## Exit codes

| Code | Meaning                                                                                           |
| ---- | ------------------------------------------------------------------------------------------------- |
| 0    | success                                                                                           |
| 1    | no results (`search`)                                                                             |
| 2    | any other error, including invalid arguments                                                      |
| 3    | scope error: not inside a registered project, registration refused, or `project which` found none |

## Environment

| Variable                      | Effect                                                              |
| ----------------------------- | ------------------------------------------------------------------- |
| `CAIRNTRAIL_HOME`             | data directory (default `~/Library/Application Support/Cairntrail`) |
| `CAIRNTRAIL_CLAUDE_ROOT`      | Claude Code projects directory                                      |
| `CAIRNTRAIL_VSCODE_USER_DIRS` | colon-separated VS Code `User` directories                          |
| `CAIRNTRAIL_DEJA_BIN`         | engine binary (the installer sets this in the launcher)             |
| `CLAUDE_CONFIG_DIR`           | respected when locating Claude Code data                            |
