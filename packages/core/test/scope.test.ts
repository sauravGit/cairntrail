import { mkdirSync, renameSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  addDeniedRoot,
  loadRegistry,
  projectForPath,
  registerProject,
  requireProject,
  ScopeError,
} from "../src/projects.js";
import { runIngest, search } from "../src/service.js";
import { claudeSession, mkProject, register, sandbox } from "./helpers.js";

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof ScopeError ? e.code : `other:${(e as Error).message}`;
  }
  return undefined;
}

describe("scope isolation: registration", () => {
  it("rejects the container folder once denied, and every parent of a project", () => {
    const sb = sandbox();
    addDeniedRoot(sb.code, sb.env);
    expect(codeOf(() => registerProject(sb.code, undefined, sb.env))).toBe("denied-root");
    register(sb, "alpha/app");
    expect(codeOf(() => registerProject(join(sb.code, "alpha"), undefined, sb.env))).toBe(
      "contains-registered-project",
    );
  });

  it("rejects the home folder and its ancestors", () => {
    const sb = sandbox();
    expect(codeOf(() => registerProject(sb.env.HOME as string, undefined, sb.env))).toBe(
      "ancestor-of-home",
    );
    expect(codeOf(() => registerProject("/", undefined, sb.env))).toBe("ancestor-of-home");
  });

  it("rejects nesting inside a registered project and duplicates", () => {
    const sb = sandbox();
    const p = register(sb, "alpha/app");
    expect(codeOf(() => registerProject(join(p.root, "src"), undefined, sb.env))).toBe(
      "not-a-directory",
    );
    mkdirSync(join(p.root, "src"));
    expect(codeOf(() => registerProject(join(p.root, "src"), undefined, sb.env))).toBe(
      "inside-registered-project",
    );
    expect(codeOf(() => registerProject(p.root, undefined, sb.env))).toBe("already-registered");
  });

  it("keeps same-basename repos as separate projects", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const b = register(sb, "beta/app");
    expect(a.name).toBe(b.name);
    expect(a.id).not.toBe(b.id);
    const reg = loadRegistry(sb.env);
    expect(projectForPath(join(a.root), reg)?.id).toBe(a.id);
    expect(projectForPath(join(b.root), reg)?.id).toBe(b.id);
  });

  it("resolves symlink aliases to the real project", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const link = join(sb.base, "link-to-app");
    symlinkSync(a.root, link);
    expect(projectForPath(link, loadRegistry(sb.env))?.id).toBe(a.id);
    expect(codeOf(() => registerProject(link, undefined, sb.env))).toBe("already-registered");
  });

  it("resolves case aliases on case-insensitive volumes (macOS APFS default)", () => {
    const sb = sandbox();
    const a = register(sb, "Alpha/App");
    const alias = join(sb.code, "alpha", "app");
    const reg = loadRegistry(sb.env);
    const found = projectForPath(alias, reg);
    // On a case-sensitive volume the alias is a different (non-existent) path: it must not match.
    if (process.platform === "darwin") expect(found?.id).toBe(a.id);
    else expect(found).toBeNull();
  });

  it("unregistered paths have no project and requireProject never falls back", () => {
    const sb = sandbox();
    register(sb, "alpha/app");
    const other = mkProject(sb, "gamma/tool");
    expect(projectForPath(other, loadRegistry(sb.env))).toBeNull();
    expect(codeOf(() => requireProject(other, sb.env))).toBe("unregistered");
    expect(codeOf(() => requireProject(sb.code, sb.env))).toBe("unregistered");
  });

  it("treats a renamed project root as unregistered (no stale match)", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const moved = join(sb.code, "alpha", "app2");
    renameSync(a.root, moved);
    expect(projectForPath(moved, loadRegistry(sb.env))).toBeNull();
  });
});

describe("scope isolation: persistence and retrieval", () => {
  it("never indexes another project's sessions and returns zero results without fallback", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const b = register(sb, "beta/app");
    claudeSession(sb, "sa", a.root, [{ role: "user", text: "alphaonly decision about queues" }]);
    claudeSession(sb, "sb", b.root, [{ role: "user", text: "betaonly negative control fact" }]);
    claudeSession(sb, "sp", sb.code, [{ role: "user", text: "containeronly chatter" }]);
    const rep = runIngest(a, { env: sb.env, roots: sb.roots });
    const cov = rep.coverage.find((c) => c.adapter === "claude-code");
    expect(cov).toMatchObject({ discovered: 3, admitted: 1, rejected: 2 });
    expect(cov?.reasons).toMatchObject({ "in-scope": 1, "other-project": 1, unregistered: 1 });
    expect(JSON.stringify(rep)).not.toContain(b.root);
    expect(search(a, "alphaonly", { env: sb.env }).transcriptHits).toHaveLength(1);
    expect(search(a, "betaonly", { env: sb.env }).transcriptHits).toHaveLength(0);
    expect(search(a, "containeronly", { env: sb.env }).transcriptHits).toHaveLength(0);
  });

  it("quarantines a session whose working directory spans two projects", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const b = register(sb, "beta/app");
    claudeSession(sb, "mixed", a.root, [
      { role: "user", text: "start in alpha mixedword" },
      { role: "user", text: "then cd to beta", cwd: b.root },
    ]);
    const rep = runIngest(a, { env: sb.env, roots: sb.roots });
    expect(rep.sessions).toEqual([
      expect.objectContaining({ sessionId: "mixed", status: "quarantined", reason: "mixed-scope" }),
    ]);
    expect(search(a, "mixedword", { env: sb.env }).transcriptHits).toHaveLength(0);
  });
});
