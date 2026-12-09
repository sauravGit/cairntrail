---
title: Agent fix setup checklist
description: The one-time steps a maintainer performs to enable the self-fixing issue pipeline.
---

Nothing here is done by the pipeline or by automation. Each step is yours. Replace
`sauravGit/cairntrail` if you fork.

## 1. API keys with spend caps

- Anthropic Console: create a workspace for this repository, add a monthly spend limit, create a
  key in it. Name it `cairntrail-agent-fix-fixer`.
- Google AI Studio or Google Cloud: create a project with a budget alert and quota limit, create
  a Gemini key restricted to the Generative Language API. Name it `cairntrail-agent-fix-reviewer`.

## 2. Environments and secrets

```sh
gh api -X PUT repos/sauravGit/cairntrail/environments/agent-fix-fixer
gh api -X PUT repos/sauravGit/cairntrail/environments/agent-fix-reviewer
gh api -X PUT repos/sauravGit/cairntrail/environments/agent-fix-publisher
gh secret set ANTHROPIC_API_KEY --repo sauravGit/cairntrail
gh secret set GEMINI_API_KEY --repo sauravGit/cairntrail
```

Each `gh secret set` prompts for the value, so it never lands in shell history. The entry
workflow passes the two keys to the round workflow as repository secrets; the environments
on the jobs are where you can later move each key and add required reviewers.

## 3. GitHub App for the publisher

1. Settings, Developer settings, GitHub Apps, New. Name `cairntrail-agent-fix`. No webhook.
2. Repository permissions: Contents read and write, Pull requests read and write. Nothing else.
3. Install it on this repository only.
4. Generate a private key, then:

```sh
gh variable set AGENT_FIX_APP_ID --repo sauravGit/cairntrail --body <app-id>
gh secret set AGENT_FIX_APP_PRIVATE_KEY --repo sauravGit/cairntrail < private-key.pem
```

Delete the `.pem` afterwards. Add the App to the bypass list of the `agent/**` branches only if
you protect them; never to `main`.

## 4. Labels

Already created in this repository: `minor`, `needs-human`, `agent-generated`, `security`. To
recreate: `gh label create minor --repo sauravGit/cairntrail`, and likewise for the others.

## 5. Branch protection and Dependabot

- `main`: require a pull request, one approval, the CI checks, and block force pushes. The
  pipeline never merges; this keeps it that way.
- Dependabot already updates GitHub Actions weekly (`.github/dependabot.yml`). Pins in the
  workflows are full SHAs, so Dependabot proposes the bump and you review it.

## 6. Tune the limits

`.github/agent-fix.yml` holds the trigger label, round count, file and line caps, blocking
severities, per-run turn and budget caps and protected paths. A test fails if the workflow and
this file disagree.
