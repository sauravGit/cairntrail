---
title: "ADR 0004: Pinned toolchain and dependency versions"
description: Versions verified at build time on 2026-12-08, and how they are kept current.
---

Status: accepted, 2026-12-08. Stable releases only; no betas.

| Tool                        | Version                                     | Why                                               |
| --------------------------- | ------------------------------------------- | ------------------------------------------------- |
| Node.js                     | 26.14.0 (LTS "Lithium"), engines `>=26.0.0` | current LTS                                       |
| pnpm                        | 12.26.0                                     | workspace, `allowBuilds` gate for install scripts |
| TypeScript                  | 7.0.2                                       |                                                   |
| Biome                       | 2.6.10                                      | lint and format in one tool                       |
| Vitest, @vitest/coverage-v8 | 5.1.2                                       |                                                   |
| fast-check                  | 4.11.0                                      | property-based tests                              |
| Stryker                     | 10.1.1                                      | mutation testing                                  |
| Playwright                  | 1.65.2                                      | E2E and brand asset rendering                     |
| @modelcontextprotocol/sdk   | 1.32.2                                      | MCP server                                        |
| zod                         | 4.6.7                                       | contracts                                         |
| esbuild                     | 0.28.2                                      | bundling                                          |
| @types/vscode               | 1.101.0                                     | matches the minimum engine                        |
| @vscode/test-electron       | 3.1.0                                       | extension tests                                   |
| @vscode/vsce, ovsx          | 4.1.1, 1.4.0                                | Marketplace and Open VSX packaging                |
| Astro, Starlight            | 7.4.14, 0.43.2                              | docs site                                         |
| release-please              | 17.12.0                                     | releases                                          |
| deja-vu                     | 0.25.4                                      | engine (ADR 0001)                                 |

GitHub Actions are pinned by commit SHA with the version in a comment. Dependabot proposes
updates; each update must pass the full suite.
