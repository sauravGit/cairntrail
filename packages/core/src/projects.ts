import { statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, parse } from "node:path";
import { PROFILE_VERSION, type ProjectRecord, Registry } from "./contracts.js";
import { readJson, withLock, writeJsonAtomic } from "./fsutil.js";
import { canonicalPath, dataHome, isWithin, projectIdFor } from "./paths.js";

export class ScopeError extends Error {
  constructor(
    message: string,
    readonly code:
      | "not-a-directory"
      | "denied-root"
      | "ancestor-of-home"
      | "contains-registered-project"
      | "inside-registered-project"
      | "already-registered"
      | "unregistered"
      | "not-found",
  ) {
    super(message);
    this.name = "ScopeError";
  }
}

export function registryPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(dataHome(env), "registry.json");
}

function emptyRegistry(): Registry {
  return { profile: PROFILE_VERSION, projects: [], deniedRoots: [] };
}

export function loadRegistry(env: NodeJS.ProcessEnv = process.env): Registry {
  return Registry.parse(readJson(registryPath(env), emptyRegistry()));
}

function saveRegistry(reg: Registry, env: NodeJS.ProcessEnv): void {
  writeJsonAtomic(registryPath(env), Registry.parse(reg));
}

/**
 * Validates a candidate project root against the policy, without persisting.
 * The rules are deliberately strict: a container of projects (for example a
 * "code" folder) is never a project, and projects never nest.
 */
export function checkRegistrable(
  candidate: string,
  reg: Registry,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const root = canonicalPath(candidate);
  let isDir = false;
  try {
    isDir = statSync(root).isDirectory();
  } catch {
    isDir = false;
  }
  if (!isDir) throw new ScopeError(`not a directory: ${root}`, "not-a-directory");
  const home = canonicalPath(env.HOME ?? homedir());
  if (isWithin(root, home) || root === parse(root).root) {
    throw new ScopeError(
      `refusing ${root}: it is your home folder or one of its parents`,
      "ancestor-of-home",
    );
  }
  for (const denied of reg.deniedRoots.map(canonicalPath)) {
    if (root === denied || isWithin(root, denied)) {
      throw new ScopeError(`refusing ${root}: it is a denied container (${denied})`, "denied-root");
    }
  }
  for (const p of reg.projects) {
    if (p.root === root) throw new ScopeError(`already registered: ${root}`, "already-registered");
    if (isWithin(root, p.root)) {
      throw new ScopeError(
        `refusing ${root}: it contains registered project ${p.root}`,
        "contains-registered-project",
      );
    }
    if (isWithin(p.root, root)) {
      throw new ScopeError(
        `refusing ${root}: it is inside registered project ${p.root}`,
        "inside-registered-project",
      );
    }
  }
  return root;
}

export function registerProject(
  candidate: string,
  name?: string,
  env: NodeJS.ProcessEnv = process.env,
): ProjectRecord {
  return withLock(`${registryPath(env)}.lock`, () => {
    const reg = loadRegistry(env);
    const root = checkRegistrable(candidate, reg, env);
    const rec: ProjectRecord = {
      id: projectIdFor(root),
      name: name ?? basename(root),
      root,
      registeredAt: new Date().toISOString(),
    };
    reg.projects.push(rec);
    saveRegistry(reg, env);
    return rec;
  });
}

export function unregisterProject(
  idOrRoot: string,
  env: NodeJS.ProcessEnv = process.env,
): ProjectRecord {
  return withLock(`${registryPath(env)}.lock`, () => {
    const reg = loadRegistry(env);
    const root = canonicalPath(idOrRoot);
    const idx = reg.projects.findIndex((p) => p.id === idOrRoot || p.root === root);
    const found = reg.projects[idx];
    if (idx < 0 || !found) throw new ScopeError(`no registered project ${idOrRoot}`, "not-found");
    reg.projects.splice(idx, 1);
    saveRegistry(reg, env);
    return found;
  });
}

export function addDeniedRoot(dir: string, env: NodeJS.ProcessEnv = process.env): string {
  return withLock(`${registryPath(env)}.lock`, () => {
    const reg = loadRegistry(env);
    const root = canonicalPath(dir);
    if (!reg.deniedRoots.includes(root)) reg.deniedRoots.push(root);
    saveRegistry(reg, env);
    return root;
  });
}

/**
 * The registered project that contains `path`, or null. Never falls back to a
 * parent, a sibling with the same basename, or "all projects".
 */
export function projectForPath(path: string, reg: Registry): ProjectRecord | null {
  const p = canonicalPath(path);
  const matches = reg.projects.filter((proj) => isWithin(proj.root, p));
  if (matches.length !== 1) return null;
  return matches[0] ?? null;
}

export function requireProject(path: string, env: NodeJS.ProcessEnv = process.env): ProjectRecord {
  const reg = loadRegistry(env);
  const proj = projectForPath(path, reg);
  if (!proj) {
    throw new ScopeError(
      `${canonicalPath(path)} is not inside a registered project. Register it with: cairntrail project add <root>`,
      "unregistered",
    );
  }
  return proj;
}
