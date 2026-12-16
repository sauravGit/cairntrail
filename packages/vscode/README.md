# Cairntrail for VS Code

Leave a trail for the next agent. This extension connects GitHub Copilot Chat to
[Cairntrail](https://github.com/sauravGit/cairntrail), so Copilot picks up where Claude Code
left off on the same project, and the other way round.

Install the extension and you are done: it carries its own Cairntrail command and transcript
engine, so there is no installer, Node or PATH setup. If VS Code asks you to restart or reload,
do that once.

1. Open a project folder. Cairntrail asks "Set up Cairntrail for this folder?" Click **Set up**.
   Nothing is registered or written before that click.
2. Copilot Chat now has the Cairntrail tools (`cairntrail_refresh`, `cairntrail_publish`,
   `cairntrail_search`, `cairntrail_status`) for that folder only.
3. Click the status bar item for the menu: **Open monitor** (opens inside VS Code), **Refresh
   context**, **Copy refresh prompt**, and **Set up Claude Code for this project**.

- The **Cairntrail** sidebar shows scope, freshness, source coverage and each agent's acquired
  revision, with Open monitor and Refresh buttons in its title bar.
- **Set up Claude Code for this project** shows the change first, keeps a backup of `.mcp.json`
  and your other servers, and adds the refresh skill. Restart Claude Code in the folder after.
- Works only in a trusted, single-folder workspace on macOS (Apple Silicon or Intel).
- Setting `cairntrail.openMonitorIn` chooses an editor tab or your browser for the monitor.

Context returned to Copilot is sent by Copilot to its model provider. Cairntrail itself has no
telemetry and no network access.
