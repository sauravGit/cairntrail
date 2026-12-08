---
title: README and project page benchmark
description: What nine trending developer-tool repositories do in their README and landing page, and what Cairntrail adopts.
---

Measured on 2026-12-08 from each repository's default-branch `README.md` (GitHub API, raw
Markdown) and its homepage. Counts are of occurrences in the Markdown source. Star counts are
those reported by the API on that date and are included only to show the sample is popular.

| Repository                         | Lines | `<picture>` | Centered blocks | Badges | GIF/video | Mermaid | `<details>` | Tables | Star history | License                |
| ---------------------------------- | ----- | ----------- | --------------- | ------ | --------- | ------- | ----------- | ------ | ------------ | ---------------------- |
| ChromeDevTools/chrome-devtools-mcp | 200   | 0           | 0               | 1      | 0         | 0       | 0           | 1      | no           | Apache-2.0             |
| stablyai/orca                      | 340   | 13          | 8               | 5      | 0         | 0       | 0           | 0      | yes          | MIT                    |
| magnitudedev/magnitude             | 89    | 2           | 4               | 5      | 0         | 0       | 0           | 0      | no           | Apache-2.0             |
| thesysdev/openui                   | 290   | 0           | 4               | 4      | 1         | 1       | 0           | 3      | no           | MIT                    |
| Infisical/infisical                | 194   | 1           | 5               | 4      | 0         | 0       | 0           | 1      | no           | not detected by GitHub |
| googleapis/mcp-toolbox             | 1151  | 0           | 2               | 9      | 0         | 0       | 34          | 0      | no           | Apache-2.0             |
| trycua/cua                         | 319   | 1           | 10              | 5      | 2         | 0       | 0           | 3      | yes          | MIT                    |
| vshulcz/deja-vu                    | 431   | 1           | 12              | 6      | 2         | 0       | 10          | 8      | no           | MIT                    |
| FiloSottile/age                    | 330   | 1           | 1               | 4      | 0         | 0       | 0           | 0      | no           | BSD-3-Clause           |

## Patterns

1. **Centered `<picture>` logo with a dark variant** (7 of 9 use centered header blocks; 6 of 9
   use `<picture>`). It keeps the logo legible in GitHub's dark theme.
2. **One sentence of value, then 4 to 6 badges.** Only one repository exceeds 6 badges, and its
   README is also the longest.
3. **A demo above the fold** where the product is visual or interactive (GIF or video in 3 of 9).
4. **A one-line install near the top**, with the full install matrix further down.
5. **A comparison table** for tools in a crowded space (deja-vu, openui).
6. **`<details>` for long reference material**, so the first screen stays short.
7. Every repository links a dedicated docs site or homepage; README length is not a proxy for
   quality (89 to 1151 lines).

## What Cairntrail adopts

- Centered `<picture>` logo in light and dark, one-line value proposition, five badges (CI,
  release, license, OpenSSF Scorecard, downloads).
- Demo of a Claude Code to Copilot Chat handoff directly under the badges (synthetic project).
- A 60-second quickstart, then "Why Cairntrail" as a comparison table.
- A Mermaid architecture diagram (GitHub renders it natively; no image to go stale).
- Compatibility matrix with explicit validation status, which none of the sample has. This is
  deliberate: the project's claim is trustworthiness, so the README shows its evidence.
- Long sections (FAQ, uninstall detail) moved to the docs site rather than `<details>`.

## What it avoids

- Install commands piped to a shell (`curl | sh`), as in some of the sample (deja-vu shows one in its hero).
  Cairntrail shows download, read, dry run, install.
- Benchmark claims without a linked method.
