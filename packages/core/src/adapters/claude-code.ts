import { readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, relative, sep } from "node:path";
import { canonicalPath } from "../paths.js";
import { readJsonl, warningsFor } from "./jsonl.js";
import type { SourceAdapter, SourceFile } from "./types.js";

/**
 * Claude Code (terminal CLI) transcripts.
 * Layout: ~/.claude/projects/<encoded-cwd>/<sessionId>.jsonl, one JSON record per
 * line; records carry `cwd`. Sub-agent side chains live under
 * <encoded-cwd>/<sessionId>/subagents/*.jsonl.
 * Verified against: docs/validation/claude-code.md.
 */
export const claudeCodeAdapter: SourceAdapter = {
  id: "claude-code",
  label: "Claude Code (CLI)",
  engineStore: "claude",
  defaultRoots(env) {
    if (env.CAIRNTRAIL_CLAUDE_ROOT) return [env.CAIRNTRAIL_CLAUDE_ROOT];
    const base = env.CLAUDE_CONFIG_DIR ?? join(env.HOME ?? homedir(), ".claude");
    return [join(base, "projects")];
  },
  discover(roots, cache) {
    const out: SourceFile[] = [];
    for (const root of roots) {
      for (const file of walkJsonl(root, 3)) {
        const st = statSync(file);
        const hit = cache?.get(file);
        if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) {
          out.push(hit.file);
          continue;
        }
        const sf = readClaudeFile(root, file, st.size, st.mtimeMs);
        cache?.set(file, { size: st.size, mtimeMs: st.mtimeMs, file: sf });
        out.push(sf);
      }
    }
    return out;
  },
  engineEnv(mirrorRoot) {
    return { DEJA_CLAUDE_ROOT: mirrorRoot, DEJA_CLAUDE_HISTORY_FILE: join(mirrorRoot, ".none") };
  },
};

export function readClaudeFile(
  root: string,
  file: string,
  size: number,
  mtimeMs: number,
): SourceFile {
  const warnings: string[] = [];
  const cwds = new Set<string>();
  let sessionId = basename(file, ".jsonl");
  let unparseable = false;
  try {
    const r = readJsonl(file);
    warnings.push(...warningsFor(r));
    for (const rec of r.records) {
      if (rec && typeof rec === "object") {
        const o = rec as Record<string, unknown>;
        if (typeof o.cwd === "string" && o.cwd.length > 0) cwds.add(canonicalPath(o.cwd));
        if (typeof o.sessionId === "string" && sessionId === basename(file, ".jsonl")) {
          sessionId = o.sessionId;
        }
      }
    }
    if (r.records.length === 0) unparseable = true;
  } catch (e) {
    unparseable = true;
    warnings.push(`read failed: ${(e as Error).message}`);
  }
  return {
    adapter: "claude-code",
    sessionId,
    path: file,
    mirrorRel: relative(root, file).split(sep).join("/"),
    companions: [],
    signals: { paths: [...cwds].sort(), multiRoot: false, unparseable },
    warnings,
    size,
    mtimeMs,
  };
}

export function* walkJsonl(dir: string, depth: number): Generator<string> {
  let entries: import("node:fs").Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory() && depth > 0) yield* walkJsonl(p, depth - 1);
    else if (e.isFile() && e.name.endsWith(".jsonl")) yield p;
  }
}
