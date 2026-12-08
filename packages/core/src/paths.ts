import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { homedir, platform } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";

/** Root of all Cairntrail-owned data. Nothing outside it is ever written by the core. */
export function dataHome(env: NodeJS.ProcessEnv = process.env): string {
  if (env.CAIRNTRAIL_HOME) return resolve(env.CAIRNTRAIL_HOME);
  const home = env.HOME ?? homedir();
  switch (platform()) {
    case "darwin":
      return join(home, "Library", "Application Support", "Cairntrail");
    case "win32":
      return join(env.LOCALAPPDATA ?? join(home, "AppData", "Local"), "Cairntrail");
    default:
      return join(env.XDG_DATA_HOME ?? join(home, ".local", "share"), "cairntrail");
  }
}

/**
 * Canonical form of a path: absolute, symlinks resolved and, on case-insensitive
 * volumes, the on-disk case (realpath.native does both on macOS APFS).
 * For a path that no longer exists, the deepest existing ancestor is resolved and
 * the missing remainder is appended unchanged.
 */
export function canonicalPath(p: string): string {
  const abs = resolve(p);
  try {
    return realpathSync.native(abs);
  } catch {
    const parent = dirname(abs);
    if (parent === abs) return abs;
    return join(canonicalPath(parent), basename(abs));
  }
}

/** True when `child` equals `root` or lies strictly inside it. Both must be canonical. */
export function isWithin(root: string, child: string): boolean {
  if (child === root) return true;
  const prefix = root.endsWith(sep) ? root : root + sep;
  return child.startsWith(prefix);
}

export function projectIdFor(canonicalRoot: string): string {
  return createHash("sha256").update(canonicalRoot).digest("hex").slice(0, 16);
}

/** Converts a file:// URI (VS Code workspace.json) to a path; returns null for other schemes. */
export function fileUriToPath(uri: string): string | null {
  if (!uri.startsWith("file://")) return null;
  try {
    const u = new URL(uri);
    if (u.host && u.host !== "localhost") return null;
    const p = decodeURIComponent(u.pathname);
    if (platform() === "win32" && /^\/[A-Za-z]:/.test(p)) return p.slice(1);
    return isAbsolute(p) ? p : null;
  } catch {
    return null;
  }
}

export interface ProjectDirs {
  root: string;
  mirror: string;
  index: string;
  sandboxHome: string;
  ledger: string;
  receipts: string;
  consumers: string;
  admission: string;
  activity: string;
  lock: string;
}

export function projectDirs(projectId: string, env: NodeJS.ProcessEnv = process.env): ProjectDirs {
  const root = join(dataHome(env), "projects", projectId);
  return {
    root,
    mirror: join(root, "mirror"),
    index: join(root, "index.db"),
    sandboxHome: join(root, "sandbox-home"),
    ledger: join(root, "ledger.jsonl"),
    receipts: join(root, "receipts.jsonl"),
    consumers: join(root, "consumers.json"),
    admission: join(root, "admission.json"),
    activity: join(root, "activity.jsonl"),
    lock: join(root, ".lock"),
  };
}
