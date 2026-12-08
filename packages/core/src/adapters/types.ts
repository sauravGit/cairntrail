import type { ScopeSignals } from "../admission.js";
import type { AgentId } from "../contracts.js";

/** One transcript file found in a source store. */
export interface SourceFile {
  adapter: AgentId;
  sessionId: string;
  /** Absolute path of the original transcript. Never modified by Cairntrail. */
  path: string;
  /** Where the file goes inside this adapter's mirror root (posix separators). */
  mirrorRel: string;
  /** Companion files the engine needs next to the transcript (e.g. workspace.json). */
  companions: { path: string; mirrorRel: string }[];
  signals: ScopeSignals;
  warnings: string[];
  size: number;
  mtimeMs: number;
}

/**
 * A source adapter knows where one agent keeps transcripts and how to read the
 * scope (working directory or workspace folder) out of them. It does not parse
 * conversation content: the engine (deja-vu) does that inside the scoped mirror.
 * Adding Codex, Cursor or another agent means adding one adapter.
 */
export interface SourceAdapter {
  id: AgentId;
  label: string;
  /** deja-vu store name served by this adapter (`deja sources`). */
  engineStore: string;
  defaultRoots(env: NodeJS.ProcessEnv): string[];
  discover(roots: string[], cache?: DiscoveryCache): SourceFile[];
  /** Environment that points the engine at this adapter's mirror root. */
  engineEnv(mirrorRoot: string): Record<string, string>;
}

/** Signals cached by (path, size, mtime) so a refresh only re-reads changed files. */
export type DiscoveryCache = Map<string, { size: number; mtimeMs: number; file: SourceFile }>;
