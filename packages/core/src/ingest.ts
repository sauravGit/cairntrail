import { rmSync, statSync } from "node:fs";
import { logActivity } from "./activity.js";
import { ADAPTERS, type SourceAdapter, type SourceFile } from "./adapters/index.js";
import { type Admission, decideAdmission } from "./admission.js";
import type { AdmissionReason, AdmissionStatus, ProjectRecord, Registry } from "./contracts.js";
import { Engine } from "./engine.js";
import { readJson, withLock, writeJsonAtomic } from "./fsutil.js";
import { syncMirror } from "./mirror.js";
import { type ProjectDirs, projectDirs } from "./paths.js";

export interface SessionAdmission {
  adapter: string;
  sessionId: string;
  status: AdmissionStatus;
  reason: AdmissionReason;
  /** Only present for sessions that touch this project (admitted or quarantined). */
  path?: string;
  warnings: string[];
  mtimeMs: number;
}

export interface AdapterCoverage {
  adapter: string;
  label: string;
  roots: string[];
  discovered: number;
  admitted: number;
  rejected: number;
  quarantined: number;
  /** Sessions whose transcript the client deleted; sanitized evidence kept within retention. */
  retained: number;
  reasons: Partial<Record<AdmissionReason, number>>;
  warnings: number;
}

export interface AdmissionReport {
  at: string;
  projectId: string;
  coverage: AdapterCoverage[];
  /** Admitted and quarantined sessions only; rejected sessions of other projects are counted, never listed. */
  sessions: SessionAdmission[];
  indexedAt: string | null;
  engineSummary: string;
  newestAdmittedMtimeMs: number;
}

export interface IngestOptions {
  env?: NodeJS.ProcessEnv;
  adapters?: readonly SourceAdapter[];
  /** Restrict roots per adapter (tests, or a user who enabled only some sources). */
  roots?: Partial<Record<string, string[]>>;
  engine?: Engine | null;
  actor?: string;
}

export function readAdmission(dirs: ProjectDirs): AdmissionReport | null {
  return readJson<AdmissionReport | null>(dirs.admission, null);
}

/**
 * Discover -> admit -> mirror -> index. Scope is decided before anything about a
 * session is persisted: rejected sessions are never linked into the mirror and
 * their paths are never stored in this project's report.
 */
export function ingest(
  project: ProjectRecord,
  reg: Registry,
  opts: IngestOptions = {},
): AdmissionReport {
  const env = opts.env ?? process.env;
  const dirs = projectDirs(project.id, env);
  const adapters = opts.adapters ?? ADAPTERS;
  return withLock(`${dirs.lock}.ingest`, () => {
    const coverage: AdapterCoverage[] = [];
    const sessions: SessionAdmission[] = [];
    let newest = 0;
    let removed = 0;
    for (const a of adapters) {
      const roots = opts.roots?.[a.id] ?? a.defaultRoots(env);
      const files = a.discover(roots);
      const admitted: SourceFile[] = [];
      const cov: AdapterCoverage = {
        adapter: a.id,
        label: a.label,
        roots,
        discovered: files.length,
        admitted: 0,
        rejected: 0,
        quarantined: 0,
        retained: 0,
        reasons: {},
        warnings: 0,
      };
      for (const f of files) {
        const d: Admission = decideAdmission(f.signals, reg.projects, project);
        cov[d.status]++;
        cov.reasons[d.reason] = (cov.reasons[d.reason] ?? 0) + 1;
        if (d.status === "admitted") {
          admitted.push(f);
          newest = Math.max(newest, f.mtimeMs || safeMtime(f.path));
        }
        if (d.status !== "rejected") {
          cov.warnings += f.warnings.length;
          sessions.push({
            adapter: a.id,
            sessionId: f.sessionId,
            status: d.status,
            reason: d.reason,
            path: f.path,
            warnings: f.warnings,
            mtimeMs: f.mtimeMs,
          });
        }
      }
      const m = syncMirror(`${dirs.mirror}/${a.id}`, admitted);
      removed += m.removed;
      cov.retained = m.retained;
      coverage.push(cov);
    }
    let engineSummary = "engine not run";
    let indexedAt: string | null = null;
    const engine = opts.engine === undefined ? new Engine(dirs) : opts.engine;
    if (engine) {
      // The engine keeps sessions whose files disappeared (it retains deleted
      // transcripts by design). A session that left this project's scope must
      // leave the index too, so any removal rebuilds the scoped index.
      if (removed > 0) rmSync(dirs.index, { recursive: true, force: true });
      engineSummary = engine.index();
      indexedAt = new Date().toISOString();
    }
    const report: AdmissionReport = {
      at: new Date().toISOString(),
      projectId: project.id,
      coverage,
      sessions,
      indexedAt,
      engineSummary,
      newestAdmittedMtimeMs: newest,
    };
    writeJsonAtomic(dirs.admission, report);
    logActivity(dirs, {
      type: "ingest",
      actor: opts.actor ?? "cli",
      summary: coverage
        .map(
          (c) =>
            `${c.adapter}: ${c.admitted} admitted, ${c.rejected} rejected, ${c.quarantined} quarantined`,
        )
        .join("; "),
    });
    return report;
  });
}

function safeMtime(p: string): number {
  try {
    return statSync(p).mtimeMs;
  } catch {
    return 0;
  }
}
