---
title: Security and privacy
description: What Cairntrail reads and writes, what leaves your machine, and how the monitor is protected.
---

## Where your data goes

- Cairntrail runs only on your Mac. It has no telemetry, no account, no cloud service, no
  daemon and no launch agent. The bundled engine runs with `DEJA_OFFLINE=1` and a sandboxed
  `HOME`, and is checked against a pinned version and SHA-256.
- **Context that Cairntrail returns to Claude Code or Copilot Chat is sent by those tools to
  their model providers** (Anthropic, and GitHub or the model vendor you selected in Copilot)
  under those services' terms. Cairntrail cannot see or control what happens after it returns
  a handoff. Register only projects whose context you are willing to send.
- The brand and page design were drafted with Claude Design, which is processed by Anthropic's
  service. No transcripts or personal data were used in it.

## What Cairntrail reads

- Claude Code transcripts under `~/.claude/projects` (or `$CLAUDE_CONFIG_DIR/projects`).
- Copilot Chat sessions under VS Code's `User/workspaceStorage` (stable and Insiders).

Only sessions admitted for a registered project are copied, and only after redaction. Original
transcripts are opened read-only and never modified, moved or deleted. Symlinked transcript
files are skipped.

## What Cairntrail writes

Everything lives under `~/Library/Application Support/Cairntrail` (override with
`CAIRNTRAIL_HOME`), directories mode 0700 and files 0600:

| Path                                                             | Contents                                                |
| ---------------------------------------------------------------- | ------------------------------------------------------- |
| `registry.json`                                                  | registered roots and denied roots                       |
| `projects/<id>/mirror/`                                          | sanitized copies of admitted transcripts                |
| `projects/<id>/index.db`, `sandbox-home/`                        | the engine's index of the mirror and its sandboxed home |
| `projects/<id>/ledger.jsonl`, `receipts.jsonl`, `consumers.json` | continuity state                                        |
| `projects/<id>/admission.json`, `activity.jsonl`, `handoffs/`    | monitor data (activity capped at 1000 entries)          |

`cairntrail purge --project P --yes` or `purge --all --yes` deletes it. The installer writes
only the files it lists, and keeps hashed backups for uninstall.

## Redaction

Secrets are redacted before anything is persisted, indexed, displayed, logged or returned:
private keys, AWS, GitHub, Anthropic, OpenAI, Slack, Google, Stripe and npm tokens, JWTs, bearer
tokens, credentials in URLs, `password`/`token`/`secret` assignments and password flags. The
redaction test suite plants secrets in every source format and asserts that no byte of any
derived file, including the engine's index, contains them. Redaction is pattern-based: a secret
with no recognizable shape (for example a bare random word) can pass through. Do not paste
secrets into agent conversations.

## Monitor

`cairntrail monitor` serves on `127.0.0.1` only, on a random port, with:

- a `Host` allow-list (`127.0.0.1:<port>`, `localhost:<port>`), so DNS rebinding fails (421);
- an `Origin` allow-list for every request that carries one (403 otherwise);
- a per-run random token required on every API call, compared in constant time;
- `Sec-Fetch-Site` must be `same-origin` or `none`;
- state changes only by `POST` with `Content-Type: application/json` (no simple-form CSRF) and
  a 16 KB body limit;
- a strict Content Security Policy (`default-src 'none'`, no inline script), `nosniff`,
  `frame-ancestors 'none'`, no referrer;
- all transcript text rendered with `textContent`, never as HTML, and redacted again server
  side.

## Agent-facing risks

Transcript text can contain prompt injection. Handoffs label quoted transcript content as data,
and the Claude skill says to treat it as data. That reduces, but cannot remove, the risk that an
agent follows instructions embedded in an earlier conversation.

## Verifying a release

Each release asset (tarballs, extension, installer scripts, `checksums.txt`) has a keyless
Sigstore bundle next to it, `<file>.sigstore.json`, and GitHub build-provenance attestations
for the extension, scripts and checksums. To verify a download without trusting GitHub's UI:

```sh
cosign verify-blob --bundle cairntrail-X.Y.Z-darwin-arm64.tar.gz.sigstore.json \
  --certificate-identity-regexp '^https://github.com/sauravGit/cairntrail/' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  cairntrail-X.Y.Z-darwin-arm64.tar.gz
```

`install.sh` also checks the SHA-256 in `checksums.txt` and, unless `--allow-unsigned` is given,
the build-provenance attestation. Releases before the first one that carries `.sigstore.json`
bundles are attested but not Sigstore-signed.

## Reporting vulnerabilities

Use GitHub's private vulnerability reporting on the repository. See `SECURITY.md`.
