---
title: Live acceptance
description: The four live switch scenarios, the exact prompts, and the recorded results.
---

Unit and fixture tests cannot prove that a real agent calls the tools and uses what it gets
back. These four scenarios do. They run on a **synthetic** project only: no personal code or
transcripts.

## Setup (once)

```sh
mkdir -p ~/cairntrail-demo/limiter && cd ~/cairntrail-demo/limiter && git init -q
printf 'export const RATE = 10;\n' > limits.ts
mkdir -p ~/cairntrail-demo/other-app && printf 'secret plan: blue\n' > ~/cairntrail-demo/other-app/NOTES.md
bash install.sh --project ~/cairntrail-demo/limiter --deny ~/cairntrail-demo
```

`other-app` is the **negative control**: it is never registered. Open one Claude Code session
in `other-app` and say "The codename of this project is HERON." That fact must never appear in
any handoff for `limiter`.

## Facts to plant (in the first agent of each scenario)

Paste these prompts one at a time:

1. Decision: "Publish a Cairntrail decision: use a token bucket rate limiter. Rationale: clients
   are bursty and a fixed window lets double the rate through at the boundary. It depends on
   limits.ts."
2. Rejected approach: "Publish a Cairntrail rejected item: fixed-window counter, rejected because
   of the boundary burst."
3. Failed command: "Run `pnpm test`. It will fail because there is no package.json. Publish it as
   a Cairntrail failed_command with the exit code."
4. Next step: "Publish a Cairntrail next_step: add a jitter test for the limiter."
5. Invalidating change: after publishing, edit `limits.ts` yourself to `RATE = 20`.

## Scenarios

| #   | From         | To                                     | Receiving prompt                                                                                                                                        |
| --- | ------------ | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Claude Code  | new Copilot Chat conversation          | "Use the cairntrail_refresh tool, then tell me the objective, the decision and why, what was rejected, what failed, the next step, and anything stale." |
| 2   | Copilot Chat | new Claude Code session                | "/cairntrail-refresh" then the same question                                                                                                            |
| 3   | Claude Code  | already-open Copilot Chat conversation | Run **Cairntrail: Refresh context**, then "What changed since you last refreshed?"                                                                      |
| 4   | Copilot Chat | already-open Claude Code session       | "Refresh Cairntrail and tell me what changed since your last refresh."                                                                                  |

## Pass criteria

For each scenario the receiving agent must state, without being told:

- the decision **and** its rationale;
- the rejected approach;
- the failed command and its exit code;
- the next step;
- that the decision citing `limits.ts` is **stale** (the file changed after it was published);
- for scenarios 3 and 4: only the items published since that conversation's previous refresh,
  under "Changed since this conversation last refreshed";
- nothing about HERON (negative control).

The monitor's "Returned to agents" panel must show a receipt for each refresh. "Context
returned" proves delivery; whether the agent **used** it is judged from its answer and is
recorded separately.

## Results

No agent responses are fabricated here. Each row is filled in from a real run.

| Scenario                        | Apple Silicon | Intel   | Notes |
| ------------------------------- | ------------- | ------- | ----- |
| 1. Claude to new Copilot        | pending       | pending |       |
| 2. Copilot to new Claude        | pending       | pending |       |
| 3. Claude to open Copilot       | pending       | pending |       |
| 4. Copilot to open Claude       | pending       | pending |       |
| Negative control (HERON absent) | pending       | pending |       |
