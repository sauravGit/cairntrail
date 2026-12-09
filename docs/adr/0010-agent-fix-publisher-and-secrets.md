---
title: "ADR 0010: agent-fix publisher token and secrets model"
description: Why only one job can push, and why each model key lives in exactly one job.
---

Status: accepted, 2026-12-09.

## Secrets

| Secret | Job | Notes |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | fixer | Dedicated key with a spend cap. |
| `GEMINI_API_KEY` | reviewer | Dedicated key with a spend cap. |
| `AGENT_FIX_APP_PRIVATE_KEY`, variable `AGENT_FIX_APP_ID` | publish | GitHub App, contents and pull requests write only. |

The fixer, reviewer and publisher run in separate environments (`agent-fix-fixer`,
`agent-fix-reviewer`, `agent-fix-publisher`) so a key can be scoped and, on plans that support it,
gated. The verify and decide jobs hold no secrets at all. A test asserts all of this.

## Why the Fixer cannot push

The Fixer job has `contents: read`, a checkout without persisted credentials, and is handed the
read-only `github.token`. Its output is a patch file. Everything that changes the repository
happens in the publisher, which re-runs the path policy, reproduces the commit from the patch with
fixed author, committer and date, and refuses to continue unless the commit SHA equals the SHA the
Reviewer approved.

## Why a GitHub App token and not GITHUB_TOKEN

Pushes and pull requests made with `GITHUB_TOKEN` do not trigger other workflows, so the agent's
pull request would get no CI. An installation token from `actions/create-github-app-token`
is minted per run, scoped to the permissions requested in the step, and expires within an hour.

## API keys now, workload identity later

Version 1 uses API keys because both providers' actions support them today. Later migration:
Anthropic and Google Cloud both offer workload identity federation from GitHub's OIDC token,
which removes long-lived keys. That needs `id-token: write` on the model jobs, so it is a
deliberate later change with its own review, not part of version 1.

## Blast radius

A fully compromised Fixer step can read its checkout, spend up to the key's cap and write a patch
artifact. It cannot push, cannot reach the Gemini key or the App key, and cannot change the
policy, because the scripts that enforce it run from the base commit in later jobs.
