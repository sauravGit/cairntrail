---
title: CI runners
description: Which GitHub-hosted macOS runners Cairntrail tests on, and how architecture is asserted.
---

Labels from the `actions/runner-images` README, checked on 2026-12-08.

| Label                         | Architecture | macOS | Used for                        |
| ----------------------------- | ------------ | ----- | ------------------------------- |
| `macos-15`                    | arm64        | 15    | oldest supported, Apple Silicon |
| `macos-26` (= `macos-latest`) | arm64        | 26    | newest, Apple Silicon           |
| `macos-15-intel`              | x86_64       | 15    | oldest supported, Intel         |
| `macos-26-intel`              | x86_64       | 26    | newest, Intel                   |

Rosetta does not count as Intel. On `-intel` runners the workflow asserts `uname -m` is
`x86_64` and `sysctl.proc_translated` is not `1`, and the installer test asserts that the
engine binary it installed is the native architecture (`file` reports `x86_64` or `arm64`).

The `-large` and `-xlarge` variants are paid and not used. macOS minutes on a private
repository count against the account's Actions quota at a multiplier.
