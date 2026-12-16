import { spawn } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { acquire, publish, readLedger, readReceipts, verifyLedger } from "../src/ledger.js";
import { projectDirs } from "../src/paths.js";
import { publishItem, refresh, status } from "../src/service.js";
import { register, sandbox } from "./helpers.js";

describe("continuity ledger", () => {
  it("publish-then-acquire: a published item is visible to the next acquire, with receipts", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const dirs = projectDirs(a.id, sb.env);
    const p = publish(a, dirs, "claude-code", {
      kind: "decision",
      text: "use advisory locks",
      rationale: "no extra infra",
    });
    expect(p.receipt).toMatchObject({
      kind: "publish",
      fromRev: 0,
      toRev: 1,
      consumer: "claude-code",
    });
    const acq = acquire(a, dirs, "copilot-chat");
    expect(acq.fromRev).toBe(0);
    expect(acq.toRev).toBe(1);
    expect(acq.newItems.map((r) => r.item.text)).toEqual(["use advisory locks"]);
    expect(acq.receipt).toMatchObject({ kind: "acquire", consumer: "copilot-chat", toRev: 1 });
    const again = acquire(a, dirs, "copilot-chat");
    expect(again.newItems).toHaveLength(0);
    expect(again.fromRev).toBe(1);
    expect(readReceipts(dirs).map((r) => r.kind)).toEqual(["publish", "acquire", "acquire"]);
  });

  it("tracks acquired revisions per consumer independently", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const dirs = projectDirs(a.id, sb.env);
    publish(a, dirs, "claude-code", { kind: "next_step", text: "one" });
    acquire(a, dirs, "copilot-chat");
    publish(a, dirs, "copilot-chat", { kind: "next_step", text: "two" });
    expect(acquire(a, dirs, "claude-code").newItems.map((r) => r.item.text)).toEqual([
      "one",
      "two",
    ]);
    expect(acquire(a, dirs, "copilot-chat").newItems.map((r) => r.item.text)).toEqual(["two"]);
  });

  it("detects stale claims when a cited file changes or disappears", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const dirs = projectDirs(a.id, sb.env);
    writeFileSync(join(a.root, "config.ts"), "export const retries = 3;\n");
    publish(a, dirs, "claude-code", {
      kind: "decision",
      text: "retries stay at 3",
      files: ["config.ts"],
    });
    expect(acquire(a, dirs, "copilot-chat").allItems[0]?.state).toBe("active");
    writeFileSync(join(a.root, "config.ts"), "export const retries = 5;\n");
    const acq = acquire(a, dirs, "copilot-chat");
    expect(acq.allItems[0]).toMatchObject({
      state: "stale",
      reasons: ["config.ts changed since rev 1"],
    });
  });

  it("marks superseded items and refuses unknown supersedes", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const dirs = projectDirs(a.id, sb.env);
    publish(a, dirs, "claude-code", { kind: "decision", text: "use redis" });
    publish(a, dirs, "copilot-chat", { kind: "decision", text: "use postgres", supersedes: 1 });
    const acq = acquire(a, dirs, "x");
    expect(acq.allItems.map((r) => r.state)).toEqual(["superseded", "active"]);
    expect(() =>
      publish(a, dirs, "claude-code", { kind: "note", text: "n", supersedes: 99 }),
    ).toThrow(/no revision 99/);
  });

  it("refuses file claims outside the project", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const dirs = projectDirs(a.id, sb.env);
    expect(() =>
      publish(a, dirs, "claude-code", {
        kind: "note",
        text: "x",
        files: ["../../beta/app/secret.ts"],
      }),
    ).toThrow(/outside project/);
  });

  it("keeps a verifiable hash chain and detects tampering", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const dirs = projectDirs(a.id, sb.env);
    for (const t of ["a", "b", "c"]) publish(a, dirs, "claude-code", { kind: "note", text: t });
    expect(verifyLedger(readLedger(dirs))).toBeNull();
    writeFileSync(
      dirs.ledger,
      readFileSync(dirs.ledger, "utf8").replace('"text":"b"', '"text":"B"'),
    );
    expect(verifyLedger(readLedger(dirs))).toBe(2);
  });

  it("ignores a torn final line from a concurrent writer", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const dirs = projectDirs(a.id, sb.env);
    publish(a, dirs, "claude-code", { kind: "note", text: "ok" });
    appendFileSync(dirs.ledger, '{"profile":"cairntrail.continuity/v0.1","rev":2,');
    expect(readLedger(dirs)).toHaveLength(1);
  });

  it("keeps every acknowledged revision readable after a torn tail (fragment without newline)", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const dirs = projectDirs(a.id, sb.env);
    publish(a, dirs, "claude-code", { kind: "note", text: "one" });
    appendFileSync(dirs.ledger, '{"profile":"cairntrail.continuity/v0.1","rev":2,');
    const r = publish(a, dirs, "claude-code", { kind: "note", text: "two" });
    const pubs = readLedger(dirs);
    expect(r.publication.rev).toBe(2);
    expect(pubs.map((p) => p.rev)).toEqual([1, 2]);
    expect(pubs[1]?.text).toBe("two");
    expect(verifyLedger(pubs)).toBeNull();
    // The unreadable fragment is kept as evidence beside the ledger, not silently discarded.
    expect(readFileSync(`${dirs.ledger}.torn`, "utf8")).toContain('"rev":2,');
  });

  it("keeps every acknowledged revision readable when the tail is complete JSON without its newline", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const dirs = projectDirs(a.id, sb.env);
    publish(a, dirs, "claude-code", { kind: "note", text: "one" });
    const full = readFileSync(dirs.ledger, "utf8");
    writeFileSync(dirs.ledger, full.replace(/\n$/, ""));
    expect(readLedger(dirs)).toHaveLength(1);
    const r = publish(a, dirs, "claude-code", { kind: "note", text: "two" });
    expect(r.publication.rev).toBe(2);
    expect(readLedger(dirs).map((p) => p.rev)).toEqual([1, 2]);
    expect(verifyLedger(readLedger(dirs))).toBeNull();
  });

  it("refuses to acknowledge a publication it cannot read back", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const dirs = projectDirs(a.id, sb.env);
    publish(a, dirs, "claude-code", { kind: "note", text: "one" });
    // A garbage line in the middle is not a torn tail; the chain after it cannot be trusted.
    appendFileSync(dirs.ledger, "not json\n");
    expect(() => publish(a, dirs, "claude-code", { kind: "note", text: "two" })).toThrow(/ledger/i);
  });

  it("reports an unreadable interior line in status, distinct from a hash mismatch, and still refuses to publish", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const dirs = projectDirs(a.id, sb.env);
    publish(a, dirs, "claude-code", { kind: "note", text: "one" });
    publish(a, dirs, "claude-code", { kind: "note", text: "two" });
    expect(status(a, sb.env).ledgerUnreadableLine).toBeNull();
    const [first, second] = readFileSync(dirs.ledger, "utf8").trim().split("\n");
    writeFileSync(dirs.ledger, `${first}\nthis row is not json\n${second}\n`);
    const s = status(a, sb.env);
    expect(s.ledgerUnreadableLine).toBe(2);
    expect(s.ledgerChainBrokenAt).toBeNull();
    expect(s.ledgerHead).toBe(2);
    expect(() => publish(a, dirs, "claude-code", { kind: "note", text: "three" })).toThrow(
      /unreadable line 2/,
    );
  });

  it("does not report a recoverable incomplete final line as a fault", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const dirs = projectDirs(a.id, sb.env);
    publish(a, dirs, "claude-code", { kind: "note", text: "one" });
    appendFileSync(dirs.ledger, '{"rev":2,"torn');
    expect(status(a, sb.env).ledgerUnreadableLine).toBeNull();
    expect(publish(a, dirs, "claude-code", { kind: "note", text: "two" }).publication.rev).toBe(2);
    expect(status(a, sb.env).ledgerUnreadableLine).toBeNull();
  });

  it("serializes concurrent writers from both agents (separate processes)", async () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const script = `
      import { publish, acquire } from ${JSON.stringify(new URL("../dist/ledger.js", import.meta.url).pathname)};
      import { projectDirs } from ${JSON.stringify(new URL("../dist/paths.js", import.meta.url).pathname)};
      const [agent, n] = process.argv.slice(2);
      const project = JSON.parse(process.env.PROJECT);
      const dirs = projectDirs(project.id, process.env);
      for (let i = 0; i < Number(n); i++) {
        publish(project, dirs, agent, { kind: "note", text: agent + " " + i });
        if (i % 5 === 0) acquire(project, dirs, agent);
      }
    `;
    const file = join(sb.base, "writer.mts");
    writeFileSync(file, script);
    const run = (agent: string) =>
      new Promise<number>((resolve, reject) => {
        const child = spawn(process.execPath, [file, agent, "25"], {
          env: { ...sb.env, PROJECT: JSON.stringify(a) },
          stdio: ["ignore", "ignore", "pipe"],
        });
        let err = "";
        child.stderr.on("data", (d) => {
          err += d;
        });
        child.on("exit", (code) => (code === 0 ? resolve(0) : reject(new Error(err))));
      });
    await Promise.all([run("claude-code"), run("copilot-chat"), run("claude-code")]);
    const pubs = readLedger(projectDirs(a.id, sb.env));
    expect(pubs).toHaveLength(75);
    expect(pubs.map((p) => p.rev)).toEqual(Array.from({ length: 75 }, (_, i) => i + 1));
    expect(verifyLedger(pubs)).toBeNull();
  });

  it("refresh renders a handoff with every planted kind and the receipt id", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    publishItem(a, "claude-code", { kind: "objective", text: "ship rate limiter" }, sb.env);
    publishItem(
      a,
      "claude-code",
      { kind: "decision", text: "token bucket", rationale: "bursty clients" },
      sb.env,
    );
    publishItem(
      a,
      "claude-code",
      { kind: "rejected", text: "fixed window", rationale: "edge spikes" },
      sb.env,
    );
    publishItem(
      a,
      "claude-code",
      { kind: "failed_command", text: "tests", command: "pnpm test", exitCode: 1 },
      sb.env,
    );
    publishItem(a, "claude-code", { kind: "next_step", text: "add jitter test" }, sb.env);
    const r = refresh(a, "copilot-chat", { env: sb.env, roots: sb.roots });
    for (const s of [
      "## Current objective",
      "token bucket",
      "Rationale: bursty clients",
      "## Rejected approaches",
      "`pnpm test` (exit 1)",
      "## Next steps",
      r.receipt.id,
      "rev 0 -> 5",
    ]) {
      expect(r.handoff).toContain(s);
    }
  });
});
