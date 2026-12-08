---
title: Roadmap
description: What is planned after v0.1, in rough order.
---

**v0.1 (current)**: macOS arm64 and Intel; Claude Code and VS Code Copilot Chat; explicit
refresh; installer; monitor; docs.

Next, in rough order, each only with tests that pass on real formats:

1. Live acceptance results recorded on Apple Silicon and Intel.
2. Homebrew tap and `npx cairntrail`, published behind manual approval.
3. Opt-in Claude Code `SessionStart` hook, once covered by tests.
4. More agents through adapters (Copilot CLI, Codex, Gemini CLI), ideally by contributing a
   Copilot Chat adapter to letta-ai/trajectory and consuming its normalized format.
5. Linux, then Windows (paths are already OS-agnostic).
6. Curated knowledge export: human-reviewed Markdown with evidence links, kept separate from
   generated files and never committed automatically.
