---
title: Agent fix workflow
description: How the agent-fix label turns an issue into a draft pull request, and how to enable it.
---

Adding the `agent-fix` label to an issue starts `.github/workflows/agent-fix.yml`, which runs the
official [Claude Code GitHub Action](https://github.com/anthropics/claude-code-action) (pinned to
commit `d305b0f`, v1.0.296). It triages the issue, reproduces it with a failing test, fixes it on
an `agent-fix/*` branch, runs the full suite and opens a **draft** pull request.

## Safety

- Runs only when the person who added the label has write access to the repository.
- Never auto-merges and never pushes to `main`: it works on `agent-fix/*` branches, opens a
  draft PR, and branch protection on `main` requires review and passing checks.
- Never runs for pull requests from forks (`allow_fork_prs: false`); it is triggered by issue
  labels only, in the base repository.
- Issue text is treated as untrusted input. The agent's tools are limited to reading and editing
  files, the project's lint, typecheck, build and test commands, git commit and push to
  `agent-fix/*`, `gh pr create --draft` and issue comments.
- Code and issue text are sent to Anthropic's API to run the agent.

## Enabling it

1. Create an Anthropic API key for this repository.
2. Add it as a repository secret named `ANTHROPIC_API_KEY`
   (Settings, Secrets and variables, Actions). The maintainer adds this; it is not in the code.
3. Create the label `agent-fix`.
4. Protect `main`: require pull request reviews and the CI checks.
