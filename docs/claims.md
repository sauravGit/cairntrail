---
title: Agent fix claims
description: Every claim made about the self-fixing issue pipeline and how it was checked.
---

Statuses: documented (taken from vendor docs), source-reviewed (read in the action's source),
fixture-tested (a test with mocked model output proves it), live-verified (observed in a real
run). Nothing below is live-verified until `docs/contributing/agent-fix-live.md` has a recorded run.

| Claim | Status | Source or test |
| --- | --- | --- |
| `claude-opus-5-5` is a listed API model id | documented, 2026-12-09 | Anthropic model docs |
| `gemini-4-carbon` is the strongest stable Gemini id | documented, 2026-12-09 | Google model docs |
| The pinned Gemini CLI version supports `gemini-4-carbon` | not verified | check on first live run |
| `claude-code-action` accepts `--max-turns`, `--max-budget-usd`, `--allowedTools` through `claude_args` | source-reviewed | action.yml at the pinned SHA |
| It runs with `contents: read` and a supplied `github_token` | source-reviewed | not live-verified |
| `run-gemini-cli` restricts tools through `settings.tools.core` | source-reviewed | action.yml and CLI docs |
| Same-family, same-model, mismatched-prefix reviewers are rejected | fixture-tested | `config.test.mjs` |
| Protected paths, size caps, symlinks, binary and malformed patches are rejected | fixture-tested | `patch.test.mjs` |
| Approval needs matching `head_sha`, round and passing verification | fixture-tested | `decision.test.mjs` |
| Unauthorized labeler, `security` label, PR, closed issue rejected | fixture-tested | `gate.test.mjs` |
| Issue text is fenced and cannot close its own fence | fixture-tested | `prompts.test.mjs` |
| Third-party actions are SHA-pinned; one key per agent job; no PR-event triggers | fixture-tested | `workflows.test.mjs` |
| Workflows pass actionlint and zizmor | source-reviewed, CI-enforced | CI job "Workflow lint" |
| A clean fix opens a pull request end to end | not verified | needs a live run |
| Concurrency cancels a superseded run; removing the label stops a run | source-reviewed | not live-verified |
