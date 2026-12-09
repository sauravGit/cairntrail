import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { copilotChatAdapter } from "../src/adapters/index.js";
import { Engine, EngineError, findDeja, parseEnvelope } from "../src/engine.js";
import { readJson, withLock } from "../src/fsutil.js";
import { canonicalPath, dataHome, fileUriToPath, isWithin, projectDirs } from "../src/paths.js";
import { register, sandbox } from "./helpers.js";

describe("edge cases", () => {
  it("withLock recovers a stale lock left by a dead process and times out on a live one", () => {
    const sb = sandbox();
    const lock = join(sb.base, "x.lock");
    writeFileSync(lock, "999999");
    expect(withLock(lock, () => 42)).toBe(42);
    writeFileSync(lock, String(process.pid));
    expect(() => withLock(lock, () => 1, 50)).toThrow(/timed out/);
    const old = new Date(Date.now() - 120_000);
    utimesSync(lock, old, old);
    expect(withLock(lock, () => 7)).toBe(7);
  });

  it("withLock keeps mutual exclusion when several processes break the same stale lock", async () => {
    const sb = sandbox();
    const lock = join(sb.base, "z.lock");
    const counter = join(sb.base, "count");
    writeFileSync(lock, "999999"); // stale: dead holder
    writeFileSync(counter, "0");
    const script = `
      import { readFileSync, writeFileSync } from "node:fs";
      import { withLock } from ${JSON.stringify(new URL("../dist/fsutil.js", import.meta.url).pathname)};
      const [lock, counter] = process.argv.slice(2);
      for (let i = 0; i < 20; i++) {
        withLock(lock, () => {
          const n = Number(readFileSync(counter, "utf8"));
          writeFileSync(counter, String(n + 1));
        });
      }
    `;
    const file = join(sb.base, "locker.mts");
    writeFileSync(file, script);
    const run = () =>
      new Promise<void>((resolve, reject) => {
        const child = spawn(process.execPath, [file, lock, counter], {
          stdio: ["ignore", "ignore", "pipe"],
        });
        let err = "";
        child.stderr.on("data", (d) => {
          err += d;
        });
        child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(err))));
      });
    await Promise.all([run(), run(), run(), run()]);
    expect(readFileSync(counter, "utf8")).toBe("80");
  });

  it("withLock never removes a lock that replaced its own", () => {
    const sb = sandbox();
    const lock = join(sb.base, "y.lock");
    withLock(lock, () => {
      // Another process judged this lock stale and took over while fn was running.
      writeFileSync(lock, "424242:other");
    });
    expect(readFileSync(lock, "utf8")).toBe("424242:other");
    expect(readdirSync(sb.base).filter((n) => n.includes(".stale-"))).toEqual([]);
  });

  it("engine errors are explicit", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    expect(() =>
      findDeja({ CAIRNTRAIL_DEJA_BIN: "", HOME: sb.base } as NodeJS.ProcessEnv),
    ).not.toThrow();
    const e = new Engine(projectDirs(a.id, sb.env), join(sb.base, "missing-deja"));
    expect(() => e.index()).toThrow(EngineError);
    expect(() => parseEnvelope("no json")).toThrow(/no JSON/);
    expect(() => parseEnvelope('{"schema_version":1}')).toThrow(/schema_version 1/);
  });

  it("path helpers", () => {
    expect(fileUriToPath("file:///Users/a%20b/x")).toBe("/Users/a b/x");
    expect(fileUriToPath("vscode-remote://ssh/x")).toBeNull();
    expect(fileUriToPath("file://otherhost/x")).toBeNull();
    expect(isWithin("/a/b", "/a/bc")).toBe(false);
    expect(isWithin("/a/b/", "/a/b/c")).toBe(true);
    expect(dataHome({ CAIRNTRAIL_HOME: "/tmp/x" })).toBe("/tmp/x");
    expect(dataHome({ HOME: "/h" })).toMatch(/Cairntrail|cairntrail/);
    expect(canonicalPath("/definitely/not/here")).toBe("/definitely/not/here");
    expect(readJson("/definitely/not/here.json", 5)).toBe(5);
  });

  it("Copilot Chat: pre-1.109 flat .json sessions, the .jsonl preference and cached discovery", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const ws = join(sb.vscodeUser, "workspaceStorage", "old");
    mkdirSync(join(ws, "chatSessions"), { recursive: true });
    writeFileSync(join(ws, "workspace.json"), JSON.stringify({ folder: `file://${a.root}` }));
    writeFileSync(
      join(ws, "chatSessions", "s1.json"),
      JSON.stringify({ sessionId: "s1", requests: [] }),
    );
    writeFileSync(join(ws, "chatSessions", "s2.json"), "{}");
    writeFileSync(
      join(ws, "chatSessions", "s2.jsonl"),
      `${JSON.stringify({ kind: 0, v: { sessionId: "s2" } })}\n`,
    );
    writeFileSync(join(ws, "chatSessions", "bad.json"), "{nope");
    const cache = new Map();
    const files = copilotChatAdapter.discover([sb.vscodeUser], cache);
    expect(files.map((f) => f.sessionId).sort()).toEqual(["bad", "s1", "s2"]);
    expect(files.find((f) => f.sessionId === "bad")?.signals.paths).toEqual([a.root]);
    expect(copilotChatAdapter.discover([sb.vscodeUser], cache)).toHaveLength(3);
    expect(copilotChatAdapter.defaultRoots({ CAIRNTRAIL_VSCODE_USER_DIRS: "/a:/b" })).toEqual([
      "/a",
      "/b",
    ]);
    const empty = join(sb.vscodeUser, "workspaceStorage", "nofolder");
    mkdirSync(join(empty, "chatSessions"), { recursive: true });
    writeFileSync(join(empty, "workspace.json"), "{}");
    writeFileSync(
      join(empty, "chatSessions", "x.jsonl"),
      `${JSON.stringify({ kind: 0, v: { sessionId: "x" } })}\n`,
    );
    const x = copilotChatAdapter.discover([sb.vscodeUser]).find((f) => f.sessionId === "x");
    expect(x?.warnings).toContain("workspace.json has no folder");
  });
});
