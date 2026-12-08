import { readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import type { SourceFile } from "./adapters/types.js";
import { ensureDir, readJson, writeFileAtomic, writeJsonAtomic } from "./fsutil.js";
import { redactDeep } from "./redact.js";

export interface MirrorResult {
  written: number;
  unchanged: number;
  removed: number;
  droppedLines: number;
}

interface Entry {
  src: string;
  dest: string;
}

type Manifest = Record<string, { srcSize: number; srcMtimeMs: number; droppedLines: number }>;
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
export function syncMirror(mirrorRoot: string, admitted: SourceFile[]): MirrorResult {
  const res: MirrorResult = { written: 0, unchanged: 0, removed: 0, droppedLines: 0 };
  const manifestPath = join(mirrorRoot, MANIFEST);
  const manifest = readJson<Manifest>(manifestPath, {});
  const next: Manifest = {};
  const wanted: Entry[] = [];
  for (const f of admitted) {
    wanted.push({ src: f.path, dest: join(mirrorRoot, ...f.mirrorRel.split("/")) });
    for (const c of f.companions)
      wanted.push({ src: c.path, dest: join(mirrorRoot, ...c.mirrorRel.split("/")) });
  }
  for (const { src, dest } of wanted) {
    let st: import("node:fs").Stats;
    try {
      st = statSync(src);
    } catch {
      continue;
    }
    const prev = manifest[dest];
    let destExists = true;
    try {
      statSync(dest);
    } catch {
      destExists = false;
    }
    if (prev && destExists && prev.srcSize === st.size && prev.srcMtimeMs === st.mtimeMs) {
      next[dest] = prev;
      res.unchanged++;
      continue;
    }
    const { text, dropped } = sanitize(readFileSync(src, "utf8"), src.endsWith(".jsonl"));
    ensureDir(dirname(dest));
    writeFileAtomic(dest, text);
    next[dest] = { srcSize: st.size, srcMtimeMs: st.mtimeMs, droppedLines: dropped };
    res.written++;
    res.droppedLines += dropped;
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
export function sanitize(raw: string, jsonl: boolean): { text: string; dropped: number } {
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
    try {
      out.push(JSON.stringify(redactDeep(JSON.parse(line))));
    } catch {
      dropped++;
    }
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
