import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { arch, platform } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ADAPTERS } from "./adapters/index.js";
import { ensureDir } from "./fsutil.js";
import type { ProjectDirs } from "./paths.js";

/**
 * Pinned deja-vu engine. Cairntrail never reads deja's index files; it only uses
 * the documented `--json` surfaces (schema_version 2) and stdout text of
 * `handoff`, as the upstream contract allows (docs/INTEGRATING.md upstream).
 */
export const DEJA_VERSION = "0.25.4";
export const DEJA_COMMIT = "36a2db727b002d12f023284a3e787bb66a602ae5";
export const DEJA_SCHEMA = 2;

export class EngineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EngineError";
  }
}

export function dejaArch(): string {
  const a = arch();
  return a === "x64" ? "amd64" : a;
}

/** Resolution order: CAIRNTRAIL_DEJA_BIN, bundled vendor dir next to dist, repo .vendor. */
export function findDeja(env: NodeJS.ProcessEnv = process.env): string {
  if (env.CAIRNTRAIL_DEJA_BIN) return env.CAIRNTRAIL_DEJA_BIN;
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(here, "..", "vendor", "deja"),
    join(here, "vendor", "deja"),
    resolve(
      here,
      "..",
      "..",
      "..",
      ".vendor",
      `deja-${DEJA_VERSION}-${platform()}-${dejaArch()}`,
      "deja",
    ),
  ];
  for (const c of candidates) if (existsSync(c)) return c;
  throw new EngineError(
    `deja-vu ${DEJA_VERSION} engine not found. Run the installer or 'pnpm deja:fetch', or set CAIRNTRAIL_DEJA_BIN.`,
  );
}

export interface EngineHit {
  sessionId: string;
  harness: string;
  updated: string;
  title?: string;
  snippets: string[];
  messages: { role: string; text: string; time?: string }[];
  score?: number;
  superseded?: string;
}

export interface EngineSession {
  id: string;
  harness: string;
  title?: string;
  started: string;
  updated: string;
  path?: string;
}

export class Engine {
  constructor(
    readonly dirs: ProjectDirs,
    readonly bin: string = findDeja(),
  ) {}

  /** Minimal, closed environment: the engine can only see the project mirror. */
  env(): Record<string, string> {
    ensureDir(this.dirs.sandboxHome);
    const env: Record<string, string> = {
      PATH: "/usr/bin:/bin",
      HOME: this.dirs.sandboxHome,
      LANG: "C.UTF-8",
      TZ: "UTC",
      DEJA_OFFLINE: "1",
      DEJA_NO_UPDATE_NOTICE: "1",
      DEJA_TUI: "0",
      DEJA_MOVED: "0",
      DEJA_INDEX_DIR: this.dirs.index,
      DEJA_STORES: ADAPTERS.map((a) => a.engineStore).join(","),
    };
    for (const a of ADAPTERS) Object.assign(env, a.engineEnv(join(this.dirs.mirror, a.id)));
    return env;
  }

  private run(args: string[], timeoutMs = 120_000): { stdout: string; stderr: string } {
    const r = spawnSync(this.bin, args, {
      env: this.env(),
      cwd: this.dirs.sandboxHome,
      encoding: "utf8",
      timeout: timeoutMs,
      maxBuffer: 64 * 1024 * 1024,
    });
    if (r.error) throw new EngineError(`deja ${args[0]} failed: ${r.error.message}`);
    // 0 ok, 1 no matches, 3 some input could not be read (indexing continued; upstream ARCHITECTURE.md).
    if (r.status !== 0 && r.status !== 1 && r.status !== 3) {
      throw new EngineError(
        `deja ${args[0]} exited ${r.status}: ${(r.stderr ?? "").slice(0, 400)}`,
      );
    }
    return { stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
  }

  version(): string {
    const out = execFileSync(this.bin, ["version"], { env: this.env(), encoding: "utf8" });
    return out.trim().replace(/^deja\s+/, "");
  }

  assertPinned(): void {
    const v = this.version();
    if (v !== DEJA_VERSION) {
      throw new EngineError(`engine version ${v} does not match pinned ${DEJA_VERSION}`);
    }
  }

  index(): string {
    return this.run(["index"]).stderr.trim();
  }

  last(n = 20): EngineSession[] {
    const out = this.run(["last", String(n), "--json"]).stdout;
    const d = parseEnvelope(out) as { sessions?: EngineSession[] };
    return d.sessions ?? [];
  }

  search(query: string, limit = 10): EngineHit[] {
    const out = this.run(["search", "--json", "--limit", String(limit), "--", query]).stdout;
    const d = parseEnvelope(out) as {
      hits?: {
        session: {
          id: string;
          harness: string;
          updated: string;
          title?: string;
          messages?: { role: string; text: string; time?: string }[];
        };
        snippets?: string[];
        score?: number;
        superseded?: string;
      }[];
    };
    return (d.hits ?? []).map((h) => ({
      sessionId: h.session.id,
      harness: h.session.harness,
      updated: h.session.updated,
      ...(h.session.title ? { title: h.session.title } : {}),
      snippets: h.snippets ?? [],
      messages: h.session.messages ?? [],
      ...(h.score !== undefined ? { score: h.score } : {}),
      ...(h.superseded ? { superseded: h.superseded } : {}),
    }));
  }

  show(id: string, harness: string, limit = 200): unknown {
    const out = this.run([
      "show",
      id,
      "--harness",
      harness,
      "--json",
      "--limit",
      String(limit),
    ]).stdout;
    return parseEnvelope(out);
  }

  /** Engine's own packaged handoff for one session (text on stdout). */
  handoff(id: string, to: string): string {
    return this.run(["handoff", id, "--to", to]).stdout.trim();
  }
}

export function parseEnvelope(stdout: string): Record<string, unknown> {
  const start = stdout.indexOf("{");
  if (start < 0) throw new EngineError("engine returned no JSON");
  const d = JSON.parse(stdout.slice(start)) as Record<string, unknown>;
  if (d.schema_version !== DEJA_SCHEMA) {
    throw new EngineError(
      `engine JSON schema_version ${String(d.schema_version)} != ${DEJA_SCHEMA}`,
    );
  }
  return d;
}

export const ENGINE_HARNESS: Record<string, string> = {
  "claude-code": "claude",
  "copilot-chat": "copilot-chat",
};
