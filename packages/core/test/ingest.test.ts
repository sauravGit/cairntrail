import {
  appendFileSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { claudeCodeAdapter } from "../src/adapters/index.js";
import { syncMirror } from "../src/mirror.js";
import { projectDirs } from "../src/paths.js";
import { runIngest, search, status } from "../src/service.js";
import { appendClaude, claudeSession, copilotSession, register, sandbox } from "./helpers.js";

describe("ingestion", () => {
  it("is idempotent: a second run changes nothing and rewrites no mirror file", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const f = claudeSession(sb, "s1", a.root, [{ role: "user", text: "idempotentword" }]);
    const r1 = runIngest(a, { env: sb.env, roots: sb.roots });
    const r2 = runIngest(a, { env: sb.env, roots: sb.roots });
    expect(r2.coverage).toEqual(r1.coverage);
    const dirs = projectDirs(a.id, sb.env);
    const sub = readdirSync(join(dirs.mirror, "claude-code")).find(
      (d) => !d.startsWith("."),
    ) as string;
    const mirrored = join(dirs.mirror, "claude-code", sub, "s1.jsonl");
    const m1 = statSync(mirrored).mtimeMs;
    runIngest(a, { env: sb.env, roots: sb.roots });
    expect(statSync(mirrored).mtimeMs).toBe(m1);
    expect(statSync(mirrored).ino).not.toBe(statSync(f).ino);
    expect(statSync(mirrored).mode & 0o777).toBe(0o600);
    expect(search(a, "idempotentword", { env: sb.env }).transcriptHits).toHaveLength(1);
  });

  it("never modifies original transcripts", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const f = claudeSession(sb, "s1", a.root, [
      { role: "user", text: "AKIAIOSFODNN7EXAMPLE stays in the original" },
    ]);
    const before = readFileSync(f);
    const st = statSync(f);
    runIngest(a, { env: sb.env, roots: sb.roots });
    expect(readFileSync(f).equals(before)).toBe(true);
    expect(statSync(f).mtimeMs).toBe(st.mtimeMs);
  });

  it("tolerates a truncated final line and reads it after the writer finishes", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const partial =
      '{"type":"user","sessionId":"s1","cwd":"x","message":{"role":"user","content":"latew';
    const f = claudeSession(sb, "s1", a.root, [{ role: "user", text: "earlyword" }], {
      trailingPartial: partial,
    });
    const r1 = runIngest(a, { env: sb.env, roots: sb.roots });
    expect(r1.sessions[0]?.warnings.join(" ")).toMatch(/final line incomplete/);
    expect(r1.sessions[0]?.status).toBe("admitted");
    writeFileSync(f, readFileSync(f, "utf8").replace(partial, ""));
    appendClaude(f, "s1", a.root, "latewordcomplete");
    runIngest(a, { env: sb.env, roots: sb.roots });
    expect(search(a, "latewordcomplete", { env: sb.env }).transcriptHits).toHaveLength(1);
  });

  it("surfaces unparseable lines as visible warnings", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const f = claudeSession(sb, "s1", a.root, [{ role: "user", text: "fine" }]);
    appendFileSync(f, "{not json}\n");
    appendClaude(f, "s1", a.root, "after the bad line");
    const r = runIngest(a, { env: sb.env, roots: sb.roots });
    expect(r.sessions[0]?.warnings).toContain("1 unparseable line(s) skipped");
    expect(r.coverage.find((c) => c.adapter === "claude-code")?.warnings).toBe(1);
  });

  it("sees appends from a concurrently written file and reports index staleness", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const f = claudeSession(sb, "s1", a.root, [{ role: "user", text: "first" }]);
    runIngest(a, { env: sb.env, roots: sb.roots });
    expect(status(a, sb.env).freshness.stale).toBe(false);
    appendClaude(f, "s1", a.root, "concurrentappendword");
    const later = new Date(Date.now() + 5000);
    utimesSync(f, later, later);
    expect(status(a, sb.env).freshness).toMatchObject({ stale: true, changedSinceIndex: 1 });
    runIngest(a, { env: sb.env, roots: sb.roots });
    expect(search(a, "concurrentappendword", { env: sb.env }).transcriptHits).toHaveLength(1);
  });

  it("reports a session that appeared after the last index, not only changed ones", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const scan = { roots: sb.roots };
    runIngest(a, { env: sb.env, roots: sb.roots });
    expect(status(a, sb.env, scan).freshness).toMatchObject({ stale: false, newSinceIndex: 0 });
    claudeSession(sb, "late", a.root, [{ role: "user", text: "brand new session" }]);
    expect(status(a, sb.env, scan).freshness).toMatchObject({
      stale: true,
      changedSinceIndex: 0,
      newSinceIndex: 1,
    });
    runIngest(a, { env: sb.env, roots: sb.roots });
    expect(status(a, sb.env, scan).freshness).toMatchObject({ stale: false, newSinceIndex: 0 });
  });

  it("does not count a new session that belongs to another project", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const other = register(sb, "alpha/other");
    runIngest(a, { env: sb.env, roots: sb.roots });
    claudeSession(sb, "elsewhere", other.root, [{ role: "user", text: "someone else's work" }]);
    expect(status(a, sb.env, { roots: sb.roots }).freshness).toMatchObject({
      stale: false,
      newSinceIndex: 0,
    });
  });

  it("admits Copilot Chat sessions by workspace folder and quarantines multi-root workspaces", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const b = register(sb, "beta/app");
    copilotSession(sb, "ws-a", { folder: a.root }, "c1", [
      { user: "copilotalphaword question", reply: "answer" },
    ]);
    copilotSession(sb, "ws-b", { folder: b.root }, "c2", [
      { user: "copilotbetaword", reply: "answer" },
    ]);
    copilotSession(sb, "ws-m", { workspace: join(sb.code, "both.code-workspace") }, "c3", [
      { user: "multirootword", reply: "x" },
    ]);
    const r = runIngest(a, { env: sb.env, roots: sb.roots });
    const cov = r.coverage.find((c) => c.adapter === "copilot-chat");
    expect(cov).toMatchObject({ discovered: 3, admitted: 1, rejected: 1, quarantined: 1 });
    expect(cov?.reasons).toMatchObject({ "multi-root-workspace": 1 });
    expect(search(a, "copilotalphaword", { env: sb.env }).transcriptHits[0]?.harness).toBe(
      "copilot-chat",
    );
    expect(search(a, "copilotbetaword", { env: sb.env }).transcriptHits).toHaveLength(0);
    expect(search(a, "multirootword", { env: sb.env }).transcriptHits).toHaveLength(0);
  });

  it("removes a session from the mirror when it stops being admitted", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const b = register(sb, "beta/app");
    const f = claudeSession(sb, "s1", a.root, [{ role: "user", text: "willmoveword" }]);
    runIngest(a, { env: sb.env, roots: sb.roots });
    expect(search(a, "willmoveword", { env: sb.env }).transcriptHits).toHaveLength(1);
    appendClaude(f, "s1", b.root, "moved to beta");
    runIngest(a, { env: sb.env, roots: sb.roots });
    expect(search(a, "willmoveword", { env: sb.env }).transcriptHits).toHaveLength(0);
  });

  it("keeps sanitized evidence when the client deletes a transcript, within retention", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const f = claudeSession(sb, "s1", a.root, [{ role: "user", text: "retainedword" }]);
    runIngest(a, { env: sb.env, roots: sb.roots });
    rmSync(f);
    const r = runIngest(a, { env: sb.env, roots: sb.roots });
    expect(r.coverage.find((c) => c.adapter === "claude-code")).toMatchObject({
      discovered: 0,
      retained: 1,
    });
    expect(search(a, "retainedword", { env: sb.env }).transcriptHits).toHaveLength(1);
  });

  it("drops retained evidence after the retention period", () => {
    const sb = sandbox();
    const root = join(sb.base, "m");
    const a = register(sb, "alpha/app");
    const f = claudeSession(sb, "s1", a.root, [{ role: "user", text: "x" }]);
    const file = claudeCodeAdapter.discover([sb.claudeRoot]);
    syncMirror(root, file);
    rmSync(f);
    const t0 = Date.now();
    expect(syncMirror(root, [], { now: t0 })).toMatchObject({ retained: 1, removed: 0 });
    expect(syncMirror(root, [], { now: t0 + 10 * 86_400_000, retentionDays: 30 })).toMatchObject({
      retained: 1,
    });
    expect(syncMirror(root, [], { now: t0 + 31 * 86_400_000, retentionDays: 30 })).toMatchObject({
      retained: 0,
      removed: 1,
    });
  });
});
