import { existsSync, readFileSync } from "node:fs";
import { appendLine, writeFileAtomic } from "./fsutil.js";
import type { ProjectDirs } from "./paths.js";
import { redactDeep } from "./redact.js";

export interface ActivityEvent {
  at: string;
  type: "ingest" | "publish" | "acquire" | "search" | "handoff" | "purge" | "error";
  actor: string;
  summary: string;
  detail?: Record<string, unknown>;
}

/** Bounded retention: the activity log keeps the newest MAX_EVENTS entries. */
export const MAX_EVENTS = 1000;

export function logActivity(dirs: ProjectDirs, e: Omit<ActivityEvent, "at">): void {
  const event: ActivityEvent = redactDeep({ at: new Date().toISOString(), ...e });
  appendLine(dirs.activity, JSON.stringify(event));
  trim(dirs);
}

function trim(dirs: ProjectDirs): void {
  const lines = readFileSync(dirs.activity, "utf8").split("\n").filter(Boolean);
  if (lines.length > MAX_EVENTS * 1.2) {
    writeFileAtomic(dirs.activity, `${lines.slice(-MAX_EVENTS).join("\n")}\n`);
  }
}

export function readActivity(dirs: ProjectDirs, limit = 200): ActivityEvent[] {
  if (!existsSync(dirs.activity)) return [];
  return readFileSync(dirs.activity, "utf8")
    .split("\n")
    .filter(Boolean)
    .slice(-limit)
    .flatMap((l) => {
      try {
        return [JSON.parse(l) as ActivityEvent];
      } catch {
        return [];
      }
    })
    .reverse();
}
