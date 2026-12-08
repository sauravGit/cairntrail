# Cairntrail for VS Code

Leave a trail for the next agent. This extension connects GitHub Copilot Chat to
[Cairntrail](https://github.com/sauravGit/cairntrail), so Copilot picks up where Claude Code
left off on the same project, and the other way round.

- Registers a project-scoped MCP server for Copilot Chat (tools: `cairntrail_refresh`,
  `cairntrail_publish`, `cairntrail_search`, `cairntrail_status`), only for a trusted,
  single-folder workspace that you registered with `cairntrail project add`.
- Status bar: project, ledger revision and index freshness. Click to refresh.
- Commands: **Cairntrail: Refresh context**, **Cairntrail: Open monitor**,
  **Cairntrail: Copy refresh prompt for Copilot Chat**.
- Sidebar: scope, freshness, source coverage and each agent's acquired revision.

Requires the Cairntrail CLI (macOS, installed by `install.sh`). Context returned to Copilot is
sent by Copilot to its model provider. Cairntrail itself has no telemetry and no network access.
