import {
  closeSync,
  existsSync,
  fstatSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { SourceFile } from "./adapters/types.js";
import { ensureDir, readJson, writeFileAtomic, writeJsonAtomic } from "./fsutil.js";
import { redactDeep } from "./redact.js";

export interface MirrorResult {
  written: number;
  unchanged: number;
  removed: number;
  droppedLines: number;
  /** Mirror files kept because their source was deleted by its client, within retention. */
  retained: number;
}

interface Entry {
  src: string;
  dest: string;
  /** Claude Code file: mirror conversation records only. */
  claude: boolean;
}

type Manifest = Record<
  string,
  { src?: string; srcSize: number; srcMtimeMs: number; droppedLines: number; goneSince?: number }
>;

/** Sanitized evidence of a transcript its client deleted (e.g. Claude Code cleanupPeriodDays) is kept this long. */
export const DEFAULT_RETENTION_DAYS = 180;
const MANIFEST = ".cairntrail-mirror.json";

/**
 * Builds the project's sanitized evidence mirror: only admitted transcripts are
 * copied, record by record, through Cairntrail's redactor into a private 0700
 * directory that the engine is pointed at. The engine therefore never sees raw
 * transcript bytes, and its index can only contain text that passed both
 * redactors (Cairntrail's here, the engine's own at index time).
 *
 * Why not hardlinks or symlinks: the engine skips symlinks (verified), and a
 * hardlink exposes raw bytes, which let a `token=<value>` the engine's patterns
 * missed reach its index (caught by test/redaction.test.ts). Files that are no
 * longer admitted are removed from the mirror.
 */
function isUnchanged(
  prev: { srcSize: number; srcMtimeMs: number } | undefined,
  dest: string,
  st: import("node:fs").Stats,
): boolean {
  return !!prev && existsSync(dest) && prev.srcSize === st.size && prev.srcMtimeMs === st.mtimeMs;
}

export function syncMirror(
  mirrorRoot: string,
  admitted: SourceFile[],
  opts: { retentionDays?: number; now?: number } = {},
): MirrorResult {
  const res: MirrorResult = { written: 0, unchanged: 0, removed: 0, droppedLines: 0, retained: 0 };
  const now = opts.now ?? Date.now();
  const retentionMs = (opts.retentionDays ?? DEFAULT_RETENTION_DAYS) * 86_400_000;
  const manifestPath = join(mirrorRoot, MANIFEST);
  const manifest = readJson<Manifest>(manifestPath, {});
  const next: Manifest = {};
  const wanted: Entry[] = [];
  for (const f of admitted) {
    wanted.push({
      src: f.path,
      dest: join(mirrorRoot, ...f.mirrorRel.split("/")),
      claude: f.adapter === "claude-code",
    });
    for (const c of f.companions)
      wanted.push({
        src: c.path,
        dest: join(mirrorRoot, ...c.mirrorRel.split("/")),
        claude: f.adapter === "claude-code",
      });
  }
  for (const { src, dest, claude } of wanted) {
    // Stat and read through one descriptor so the content matches the size and mtime recorded.
    let fd: number;
    try {
      fd = openSync(src, "r");
    } catch {
      continue;
    }
    let st: import("node:fs").Stats;
    let raw: string | undefined;
    try {
      st = fstatSync(fd);
      if (!isUnchanged(manifest[dest], dest, st)) raw = readFileSync(fd, "utf8");
    } catch {
      continue;
    } finally {
      closeSync(fd);
    }
    const prev = manifest[dest];
    if (raw === undefined && prev) {
      next[dest] = { ...prev, src };
      res.unchanged++;
      continue;
    }
    const { text, dropped } = sanitize(raw ?? "", src.endsWith(".jsonl"), {
      claudeConversationOnly: claude,
    });
    ensureDir(dirname(dest));
    writeFileAtomic(dest, text);
    next[dest] = { src, srcSize: st.size, srcMtimeMs: st.mtimeMs, droppedLines: dropped };
    res.written++;
    res.droppedLines += dropped;
  }
  // A source that vanished (its client cleaned it up) keeps its sanitized evidence
  // for the retention period. A source that still exists but is no longer admitted
  // (scope changed) is removed at once.
  for (const [dest, entry] of Object.entries(manifest)) {
    if (dest in next || !entry.src) continue;
    let srcExists = true;
    try {
      statSync(entry.src);
    } catch {
      srcExists = false;
    }
    const goneSince = entry.goneSince ?? now;
    if (!srcExists && now - goneSince < retentionMs) {
      next[dest] = { ...entry, goneSince };
      res.retained++;
    }
  }
  for (const existing of walkFiles(mirrorRoot)) {
    if (existing === manifestPath) continue;
    if (!(existing in next)) {
      rmSync(existing, { force: true });
      res.removed++;
    }
  }
  ensureDir(mirrorRoot);
  writeJsonAtomic(manifestPath, next);
  return res;
}

/**
 * JSONL: each complete line is parsed, every string value redacted, and the record
 * re-serialized; unparseable lines and an incomplete final line are dropped (they
 * are reported by the adapter and re-read on the next refresh). JSON: same, whole file.
 */
/**
 * Claude Code transcripts mix conversation with client records (attachments such as the
 * signed-in account, organization id and full system prompt, API request shapes, hook
 * summaries). Only conversation records are mirrored; the rest never reach the index.
 * Applied to Claude Code files only: Copilot Chat agent transcripts use other string types.
 */
const CLAUDE_CONVERSATION_TYPES = new Set(["user", "assistant", "summary"]);

function isClientRecord(o: unknown): boolean {
  if (typeof o !== "object" || o === null || Array.isArray(o)) return false;
  const t = (o as { type?: unknown }).type;
  return typeof t === "string" && !CLAUDE_CONVERSATION_TYPES.has(t);
}

export function sanitize(
  raw: string,
  jsonl: boolean,
  opts: { claudeConversationOnly?: boolean } = {},
): { text: string; dropped: number } {
  if (!jsonl) {
    try {
      return { text: JSON.stringify(redactDeep(JSON.parse(raw))), dropped: 0 };
    } catch {
      return { text: "{}", dropped: 1 };
    }
  }
  const complete = raw.endsWith("\n") ? raw : raw.slice(0, raw.lastIndexOf("\n") + 1);
  let dropped = complete.length === raw.length ? 0 : 1;
  const out: string[] = [];
  for (const line of complete.split("\n")) {
    if (!line.trim()) continue;
    let o: unknown;
    try {
      o = JSON.parse(line);
    } catch {
      dropped++;
      continue;
    }
    if (opts.claudeConversationOnly && isClientRecord(o)) continue;
    out.push(JSON.stringify(redactDeep(o)));
  }
  return { text: out.length ? `${out.join("\n")}\n` : "", dropped };
}

function* walkFiles(dir: string): Generator<string> {
  let entries: import("node:fs").Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walkFiles(p);
    else yield p;
  }
}
