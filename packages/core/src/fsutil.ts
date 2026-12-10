import { randomBytes } from "node:crypto";
import {
  closeSync,
  existsSync,
  fstatSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeSync,
} from "node:fs";
import { dirname } from "node:path";

export function ensureDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
}

/** Write via a temp file and rename, so readers never see a half-written file. */
export function writeFileAtomic(path: string, data: string): void {
  ensureDir(dirname(path));
  const tmp = `${path}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  const fd = openSync(tmp, "w", 0o600);
  try {
    writeSync(fd, data);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, path);
}

export function readJson<T>(path: string, fallback: T): T {
  if (!existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

export function appendLine(path: string, line: string): void {
  ensureDir(dirname(path));
  const fd = openSync(path, "a+", 0o600);
  try {
    // A crash can leave a final line without its newline. Appending straight after it would fuse
    // the new record into the fragment, and readers would drop both.
    const size = fstatSync(fd).size;
    const last = Buffer.alloc(1);
    const needsBreak = size > 0 && readSync(fd, last, 0, 1, size - 1) === 1 && last[0] !== 0x0a;
    writeSync(fd, `${needsBreak ? "\n" : ""}${line}\n`);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

const sleepBuf = new Int32Array(new SharedArrayBuffer(4));
function sleepMs(ms: number): void {
  Atomics.wait(sleepBuf, 0, 0, ms);
}

/**
 * Cross-process exclusive lock using O_EXCL lock files. Used to serialize
 * writers from both agents (Claude Code MCP and Copilot Chat MCP run as
 * separate processes against the same project ledger).
 */
export function withLock<T>(lockPath: string, fn: () => T, timeoutMs = 10_000): T {
  ensureDir(dirname(lockPath));
  const deadline = Date.now() + timeoutMs;
  // Unique per acquisition, so a holder can tell its own lock file from a replacement.
  const token = `${process.pid}:${randomBytes(8).toString("hex")}`;
  let fd: number | undefined;
  while (fd === undefined) {
    try {
      fd = openSync(lockPath, "wx", 0o600);
      writeSync(fd, token);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      try {
        const seen = readFileSync(lockPath, "utf8");
        const holder = Number.parseInt(seen, 10);
        const age = Date.now() - statSync(lockPath).mtimeMs;
        if ((Number.isFinite(holder) && !pidAlive(holder)) || age > 60_000) {
          breakStaleLock(lockPath, seen, token);
          continue;
        }
      } catch {
        // Lock vanished or was taken between checks; retry.
      }
      if (Date.now() > deadline) throw new Error(`timed out waiting for lock ${lockPath}`);
      sleepMs(5 + Math.floor(Math.random() * 20));
    }
  }
  try {
    return fn();
  } finally {
    closeSync(fd);
    // Remove the lock only if it is still ours: a lock judged stale may have been replaced.
    try {
      if (readFileSync(lockPath, "utf8") === token) rmSync(lockPath, { force: true });
    } catch {
      // Already gone.
    }
  }
}

/**
 * Breaks a stale lock without deleting a fresh one. Two waiters can both judge the same
 * lock stale; a plain delete would let the second remove the lock the first just took.
 * Breakers therefore serialize on a second O_EXCL file and delete the lock only if it
 * still holds exactly what was judged stale. A live lock is never moved or deleted.
 */
function breakStaleLock(lockPath: string, seen: string, token: string): void {
  const breaker = `${lockPath}.break`;
  let fd: number;
  try {
    fd = openSync(breaker, "wx", 0o600);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    // A breaker that died mid-break leaves its file behind; it only ever lives for a moment.
    try {
      if (Date.now() - statSync(breaker).mtimeMs > 5_000) rmSync(breaker, { force: true });
    } catch {
      // Gone already.
    }
    return;
  }
  try {
    writeSync(fd, token);
    if (readFileSync(lockPath, "utf8") === seen) rmSync(lockPath, { force: true });
  } catch {
    // The lock vanished meanwhile; nothing to break.
  } finally {
    closeSync(fd);
    rmSync(breaker, { force: true });
  }
}

export function writeJsonAtomic(path: string, value: unknown): void {
  writeFileAtomic(path, `${JSON.stringify(value, null, 2)}\n`);
}
