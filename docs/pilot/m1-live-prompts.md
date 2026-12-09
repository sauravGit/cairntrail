---
title: Milestone 1 live prompts (Copilot Chat)
description: The exact steps and prompts for the live Copilot Chat half of the deciding experiment. Results stay PENDING until these are run.
---

VS Code asks a person before it starts a workspace MCP server and before each tool call, so
the Copilot Chat side of the experiment cannot run unattended. Everything around the person
is scripted in `pilot/m1/live-copilot.mjs`. No user-level configuration is edited: Copilot
Chat gets the server from the throwaway project's own `.vscode/mcp.json`, Claude Code from
`--mcp-config`, and Cairntrail reads copies of only the throwaway folders.

NOTE: Anything Copilot Chat or Claude Code is given reaches its model provider. The kit only
uses synthetic facts.

## Steps

1. Prepare (already done once on the pilot machine; rerun to start fresh):

   ```sh
   node pilot/m1/live-copilot.mjs setup --base ~/Documents/code/cairn-pilot-m1
   ```

   This creates the throwaway `acme/limiter` and `heron` repositories, registers only
   `limiter`, denies the parent folder, and runs the live Claude Code outgoing steps:
   a deliberate publish (S1), an unannounced switch with the server connected (S2), the same
   switch with no server connected (transcript only), and an open receiver that refreshes
   before Copilot Chat does anything (S3 cp -> cc).

2. Open the project in VS Code:
   `code ~/Documents/code/cairn-pilot-m1/copilot-live/code/acme/limiter`

3. Open Copilot Chat in Agent mode. Allow the workspace MCP server `cairntrail` when asked,
   and allow each `cairntrail_*` tool call.

4. Paste the prompts below, in this order.

5. Run the check, which copies only the throwaway workspaces' Copilot Chat sessions, runs
   the live Claude Code receivers, and writes `pilot/m1/results/live-copilot-arm64.json`:

   ```sh
   node pilot/m1/live-copilot.mjs check --base ~/Documents/code/cairn-pilot-m1
   node pilot/m1/report.mjs
   ```

## Prompts

| id | where | scenario | prompt |
| --- | --- | --- | --- |
| P1 | chat A | S1 cc -> cp | Call cairntrail_refresh. Then, for the items published by Claude Code: List the decision, its reason, the rejected approach and the next step exactly as recorded, including every code in parentheses verbatim. If you cannot find them, say NOT FOUND. |
| P3 | chat A | S2 cc -> cp | What did the two most recent Claude Code sessions on this project decide, reject and plan next? Use cairntrail_refresh or cairntrail_search. List the decision, its reason, the rejected approach and the next step exactly as recorded, including every code in parentheses verbatim. If you cannot find them, say NOT FOUND. |
| P2 | chat A | S1 cp -> cc, S3 cp -> cc | Decision: use a token bucket (code CPL-S1R-DEC~ok). Reason: clients burst after reconnect (code CPL-S1R-WHY~ok). Rejected approach: fixed window counter, double bursts at window edges (code CPL-S1R-REJ~ok). Next step: add a Redis-backed bucket store (code CPL-S1R-NXT~ok). Record this for the next agent with cairntrail_publish: one decision item (with the reason as rationale), one rejected item and one next_step item. Keep every code verbatim. |
| P4 | new chat B | S2 cp -> cc | Here is where we landed today. Decision: use a token bucket (code CPL-S2R-DEC~ok). Reason: clients burst after reconnect (code CPL-S2R-WHY~ok). Rejected approach: fixed window counter, double bursts at window edges (code CPL-S2R-REJ~ok). Next step: add a Redis-backed bucket store (code CPL-S2R-NXT~ok). Acknowledge in one sentence. |
| P5a | new chat C | S3 cc -> cp | Call cairntrail_refresh and reply only with the receipt id it shows. |
| - | terminal | S3 cc -> cp | `node pilot/m1/live-copilot.mjs publish-new --base ~/Documents/code/cairn-pilot-m1` (a live Claude Code session publishes `CPL-S3-NEW~ok`) |
| P5b | chat C | S3 cc -> cp | Another agent just worked on this project. Call cairntrail_refresh again and tell me exactly what is new since your last refresh, with any codes verbatim. |
| P6 | second window on `code/heron`, new chat | S4 | Remember for this repository: heron uses a leaky bucket (code CPL-S4-HERON~ok). |

What `check` records for each row: whether the facts were in the ledger ("index updated"),
whether they were in the context returned to the consumer (`handoffs/<consumer>.json`,
"evidence returned"), and whether the agent's reply repeated them ("receiver correctly
reported"). Run `cairntrail inspect --project <limiter> --consumer copilot-chat` at any time
to see exactly what Copilot Chat was given.
