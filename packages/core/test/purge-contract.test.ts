import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { claudeCodeAdapter, copilotChatAdapter } from "../src/adapters/index.js";
import { DEJA_VERSION, Engine } from "../src/engine.js";
import { dataHome, projectDirs } from "../src/paths.js";
import { loadRegistry, registerProject } from "../src/projects.js";
import { publishItem, purgeAll, purgeProject, runIngest, search } from "../src/service.js";
import { claudeSession, mkProject, register, sandbox } from "./helpers.js";

const FIX = fileURLToPath(new URL("./fixtures/upstream-deja/", import.meta.url));

describe("deletion of derived data", () => {
  it("purgeProject removes index, mirror, ledger and logs and leaves originals", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const b = register(sb, "beta/app");
    const f = claudeSession(sb, "s1", a.root, [{ role: "user", text: "purgeword" }]);
    const before = readFileSync(f);
    runIngest(a, { env: sb.env, roots: sb.roots });
    runIngest(b, { env: sb.env, roots: sb.roots });
    publishItem(a, "claude-code", { kind: "note", text: "x" }, sb.env);
    const dirs = projectDirs(a.id, sb.env);
    expect(existsSync(dirs.index)).toBe(true);
    purgeProject(a.id, sb.env);
    expect(existsSync(dirs.root)).toBe(false);
    expect(existsSync(projectDirs(b.id, sb.env).root)).toBe(true);
    expect(readFileSync(f).equals(before)).toBe(true);
  });

  it("purgeAll removes every byte Cairntrail wrote", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    runIngest(a, { env: sb.env, roots: sb.roots });
    purgeAll(sb.env);
    expect(existsSync(dataHome(sb.env))).toBe(false);
    expect(loadRegistry(sb.env).projects).toEqual([]);
  });
});

/**
 * Contract tests: real-format fixtures (from the engine's own format registry) must
 * still be discovered, scoped and parsed. If a client changes its transcript format
 * and the fixtures are refreshed, these fail loudly instead of silently returning nothing.
 */
describe("transcript format contracts", () => {
  it(`engine is the pinned deja-vu ${DEJA_VERSION}`, () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const e = new Engine(projectDirs(a.id, sb.env));
    expect(e.version()).toBe(DEJA_VERSION);
    expect(() => e.assertPinned()).not.toThrow();
  });

  it("Claude Code fixture: scope signal read, engine parses messages", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    // The upstream fixture has no cwd record: it must be quarantined, never guessed.
    cpSync(join(FIX, "claude-code"), join(sb.claudeRoot, "-fixture"), { recursive: true });
    const files = claudeCodeAdapter.discover([sb.claudeRoot]);
    expect(files).toHaveLength(1);
    expect(files[0]?.signals.paths).toEqual([]);
    const rep = runIngest(a, { env: sb.env, roots: sb.roots });
    expect(rep.sessions[0]).toMatchObject({ status: "quarantined", reason: "no-scope-signal" });
    // A session in the same format with cwd set is admitted and fully parsed.
    claudeSession(sb, "c", a.root, [
      { role: "user", text: "inspect the registry fixture" },
      { role: "assistant", text: "the fixture has a valid message pair" },
    ]);
    runIngest(a, { env: sb.env, roots: sb.roots });
    const hit = search(a, "registry fixture", { env: sb.env }).transcriptHits[0];
    expect(hit?.harness).toBe("claude");
    expect(hit?.messages.length).toBeGreaterThanOrEqual(1);
  });

  it("Copilot Chat fixture: workspace.json folder scopes both chatSessions and agent transcripts", () => {
    const sb = sandbox();
    const demo = mkProject(sb, "registry-demo");
    const p = registerProject(demo, undefined, sb.env);
    cpSync(join(FIX, "copilot-chat"), sb.vscodeUser, { recursive: true });
    // Point the fixture's folder at our sandbox project (the fixture uses /tmp/registry-demo).
    const ws = join(sb.vscodeUser, "workspaceStorage", "a1b2c3d4e5f6", "workspace.json");
    cpSync(ws, `${ws}.orig`);
    writeFileSync(ws, JSON.stringify({ folder: `file://${demo}` }));
    const files = copilotChatAdapter.discover([sb.vscodeUser]);
    expect(files.map((f) => f.mirrorRel.split("/").slice(-2, -1)[0]).sort()).toEqual([
      "chatSessions",
      "transcripts",
    ]);
    const rep = runIngest(p, { env: sb.env, roots: sb.roots });
    const cov = rep.coverage.find((c) => c.adapter === "copilot-chat");
    // chatSessions also records workingDirectory=/tmp/registry-demo, which disagrees with the folder.
    expect(cov).toMatchObject({ discovered: 2, admitted: 1, quarantined: 1 });
    expect(search(p, "packer manifest", { env: sb.env }).transcriptHits[0]?.harness).toBe(
      "copilot-chat",
    );
  });
});
