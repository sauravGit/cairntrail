---
title: Agent fix threat model
description: What the self-fixing issue pipeline defends against, and what it does not.
---

Assets: the repository contents, the model API keys (spend), the GitHub App key, and the
trust people place in a pull request that says it was reviewed.

| Threat | Defence | Status |
| --- | --- | --- |
| Prompt injection through the issue body or comments | Text is fenced with a per-run nonce and labelled untrusted in both prompts; it never enters a shell command or a workflow expression that becomes shell; the Fixer cannot push; a human reviews the pull request. | fixture-tested (prompts), source-reviewed (workflow) |
| Injection that targets the Reviewer through the patch | Reviewer has read-only tools, only the Gemini key, JSON-only output validated against a schema, and its approval is bound to the commit SHA. | fixture-tested, source-reviewed |
| Secret exfiltration | One model key per job; verify and decide hold none; added lines are scanned for secret-looking values; the ledger is scrubbed; Fixer tools exclude web access. | fixture-tested, source-reviewed |
| Malicious dependency or workflow changes | Lockfiles, `.github/**`, release config, `SECURITY.md`, installers, `scripts/agent-fix/**` and `schemas/agent-fix/**` are protected by a hard-coded floor the config can add to but not remove from; the publisher re-checks. | fixture-tested |
| Label abuse | The labeler must have write, maintain or admin permission; issues with the `security` label are rejected; pull requests are rejected; the event must be `labeled`. | fixture-tested |
| Reviewer manipulation (same family, fallback, stale verdict) | Config rejects same-family pairs; no fallback; `head_sha` and round must match; missing or malformed output is a failure. | fixture-tested |
| Denial of wallet | Per-run `--max-turns` and `--max-budget-usd`, at most 3 rounds, caps on files and lines, one run per issue with cancel-in-progress, spend-capped dedicated keys. | source-reviewed |
| Stale verdict replay | The decision requires the verdict's `head_sha` to equal the commit built in the same round; the publisher reproduces that commit byte for byte. | fixture-tested |
| Duplicate or racing events | Concurrency group per issue, newer run supersedes; removing the label starts a run whose gate exits. | source-reviewed |

## Known limitations

- The verify job executes the patch's own code (install, build, tests). It holds no secrets and
  `contents: read` only, but it can use that read token. A patch that attacks the runner is
  limited to what a read-only token on a public repository allows.
- `claude-code-action` behaviour with only `contents: read` and a supplied `github_token` is
  source-reviewed, not live-verified.
- The Reviewer is a model. It can be wrong; humans still review and merge.
- Branch protection, required reviews and the GitHub App are configured by the maintainer, not by
  this repository's code. See the setup checklist.
