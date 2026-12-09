# Security policy

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub's private vulnerability
reporting: <https://github.com/sauravGit/cairntrail/security/advisories/new> (the
repository's **Security** tab, **Report a vulnerability**).
Do not open a public issue for security problems.

You can expect an acknowledgement within 7 days. Fixes are released as patch
versions and credited in the advisory unless you prefer otherwise.

## Supported versions

| Version | Supported |
| ------- | --------- |
| 0.1.x   | Yes       |

## Scope

In scope: project scope isolation (sessions from one project reaching another),
redaction failures, the loopback monitor (CSRF, DNS rebinding, XSS, origin checks),
the installer and uninstaller (checksum or signature bypass, unexpected file
changes), and supply-chain issues in release artifacts.

Out of scope: secrets that have no recognizable shape (pattern redaction is a floor,
see [docs/security.md](docs/security.md)), and anything that requires an attacker
who can already run code as your user.

## Data handling summary

Cairntrail reads transcripts locally and never uploads them. Context it returns to
Claude Code or GitHub Copilot is sent by those tools to their model providers, under
their terms. Cairntrail has no telemetry, no daemon and no cloud service.
