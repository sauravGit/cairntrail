import type { AdmissionReason, AdmissionStatus, ProjectRecord } from "./contracts.js";
import { isWithin } from "./paths.js";

/** What an adapter could learn about where a session ran. Paths must be canonical. */
export interface ScopeSignals {
  /** Every working directory / workspace folder the session recorded. */
  paths: string[];
  /** The session belongs to a multi-root workspace (several folders). */
  multiRoot: boolean;
  /** The adapter could not parse enough of the file to read scope. */
  unparseable: boolean;
}

export interface Admission {
  status: AdmissionStatus;
  reason: AdmissionReason;
  /** Project ids the signals pointed at (for diagnostics only). */
  matched: string[];
}

function ownerOf(path: string, projects: readonly ProjectRecord[]): string | null {
  const owners = projects.filter((p) => isWithin(p.root, path));
  return owners.length === 1 && owners[0] ? owners[0].id : null;
}

/**
 * Decides whether a session may enter `target`'s index. Pure and total, so it is
 * covered by property-based and mutation tests. Scope is enforced here, before
 * anything is persisted, and again at retrieval because each project has its own
 * index (no shared index exists to fall back to).
 */
export function decideAdmission(
  signals: ScopeSignals,
  projects: readonly ProjectRecord[],
  target: ProjectRecord,
): Admission {
  if (signals.unparseable && signals.paths.length === 0) {
    return { status: "quarantined", reason: "unparseable", matched: [] };
  }
  if (signals.multiRoot) {
    return { status: "quarantined", reason: "multi-root-workspace", matched: [] };
  }
  if (signals.paths.length === 0) {
    return { status: "quarantined", reason: "no-scope-signal", matched: [] };
  }
  const owners = signals.paths.map((p) => ownerOf(p, projects));
  const matched = [...new Set(owners.filter((o): o is string => o !== null))].sort();
  const allTarget = owners.every((o) => o === target.id);
  if (allTarget) return { status: "admitted", reason: "in-scope", matched };
  if (owners.some((o) => o === target.id)) {
    return { status: "quarantined", reason: "mixed-scope", matched };
  }
  if (owners.every((o) => o !== null)) {
    return { status: "rejected", reason: "other-project", matched };
  }
  return { status: "rejected", reason: "unregistered", matched };
}
