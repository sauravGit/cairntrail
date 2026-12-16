import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sha256 } from "../src/ledger.js";
import { projectDirs } from "../src/paths.js";
import {
  CHECKPOINT,
  describeContents,
  inspect,
  publishItem,
  readReceipts,
  refresh,
  TRANSCRIPT,
} from "../src/service.js";
import { claudeSession, copilotSession, register, sandbox } from "./helpers.js";

describe("inspect and record labels", () => {
  it("shows saved checkpoints and transcript evidence by agent, refreshes, and what was returned", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    claudeSession(sb, "c1", a.root, [
      { role: "user", text: "work" },
      { role: "assistant", text: "unannounced: buckets in a sharded map" },
    ]);
    copilotSession(sb, "ws1", { folder: a.root }, "p1", [{ user: "hi", reply: "copilot work" }]);
    publishItem(
      a,
      "claude-code",
      { kind: "decision", text: "token bucket", rationale: "bursty" },
      sb.env,
    );
    const r = refresh(a, "copilot-chat", { env: sb.env, roots: sb.roots, engine: null });

    const i = inspect(a, sb.env);
    expect(i.project.id).toBe(a.id);
    expect(i.ledgerHead).toBe(1);
    const saved = i.records.filter((x) => x.record === "saved checkpoint");
    const evidence = i.records.filter((x) => x.record === "transcript evidence");
    expect(saved).toEqual([
      expect.objectContaining({ agent: "claude-code", ref: "rev 1 decision", state: "active" }),
    ]);
    expect(evidence.map((x) => x.agent).sort()).toEqual(["claude-code", "copilot-chat"]);
    expect(evidence.every((x) => x.state === "admitted")).toBe(true);
    expect(i.consumers).toEqual([
      expect.objectContaining({
        consumer: "copilot-chat",
        acquiredRev: 1,
        receiptId: r.receipt.id,
      }),
    ]);
    expect(i.returned).toHaveLength(1);
    expect(i.returned[0]?.handoff).toBe(r.handoff);
  });

  it("labels each handoff section as a saved checkpoint or transcript evidence", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    publishItem(a, "claude-code", { kind: "rejected", text: "fixed window" }, sb.env);
    const r = refresh(a, "copilot-chat", { env: sb.env, roots: sb.roots, engine: null });
    expect(r.handoff).toContain(`## Rejected approaches ${CHECKPOINT}`);
    expect(r.handoff).toContain(`Sections marked ${TRANSCRIPT}`);
  });
});

describe("refresh by conversation, stale claims and delivery receipts", () => {
  it("two conversations on one consumer each see everything as new, and since narrows it", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    publishItem(a, "claude-code", { kind: "decision", text: "token bucket" }, sb.env);
    const o = { env: sb.env, roots: sb.roots, engine: null, since: 0 };
    const first = refresh(a, "copilot-chat", o);
    const second = refresh(a, "copilot-chat", o);
    expect(first.acquire.newItems).toHaveLength(1);
    expect(second.acquire.newItems).toHaveLength(1);
    const later = refresh(a, "copilot-chat", { ...o, since: first.acquire.toRev });
    expect(later.acquire.newItems).toHaveLength(0);
    expect(later.handoff).toContain(`since=${later.acquire.toRev}`);
  });

  it("does not say nothing changed when a cited file changed", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const file = join(a.root, "limits.ts");
    writeFileSync(file, "export const burst = 10;\n");
    publishItem(
      a,
      "claude-code",
      { kind: "decision", text: "burst 10", files: ["limits.ts"] },
      sb.env,
    );
    const o = { env: sb.env, roots: sb.roots, engine: null };
    refresh(a, "copilot-chat", o);
    writeFileSync(file, "export const burst = 99;\n");
    const r = refresh(a, "copilot-chat", o);
    expect(r.handoff).toContain("No new publications.");
    expect(r.handoff).toContain("stale or superseded now; rev 1");
    expect(r.handoff).not.toContain("Nothing new in the ledger");
  });

  it("warns about a stale earlier decision inside the change summary when new items arrive too", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const file = join(a.root, "limits.ts");
    writeFileSync(file, "export const burst = 10;\n");
    publishItem(
      a,
      "claude-code",
      { kind: "decision", text: "burst 10", files: ["limits.ts"] },
      sb.env,
    );
    const o = { env: sb.env, roots: sb.roots, engine: null };
    const first = refresh(a, "copilot-chat", o);
    expect(first.handoff).toContain("burst 10");
    writeFileSync(file, "export const burst = 99;\n");
    publishItem(a, "claude-code", { kind: "note", text: "limits were raised" }, sb.env);
    const r = refresh(a, "copilot-chat", { ...o, since: 1 });

    // Only the change-summary section counts; the later full-handoff sections would also match.
    const start = r.handoff.indexOf("## Changed since this conversation last refreshed");
    const summary = r.handoff.slice(start, r.handoff.indexOf("\n## ", start + 1));
    expect(summary).toContain("limits were raised");
    expect(summary).toContain("WARNING 1 earlier claim(s) are stale or superseded now; rev 1");
    expect(summary).not.toContain("No new publications.");
    expect(r.handoff).toContain("## Stale or superseded claims");
  });

  it("does not count a new item that is itself stale as an earlier stale claim", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const file = join(a.root, "limits.ts");
    writeFileSync(file, "export const burst = 10;\n");
    publishItem(
      a,
      "claude-code",
      { kind: "decision", text: "burst 10", files: ["limits.ts"] },
      sb.env,
    );
    writeFileSync(file, "export const burst = 99;\n");
    const r = refresh(a, "copilot-chat", { env: sb.env, roots: sb.roots, engine: null });
    const start = r.handoff.indexOf("## Changed since this conversation last refreshed");
    const summary = r.handoff.slice(start, r.handoff.indexOf("\n## ", start + 1));
    expect(summary).toContain("WARNING STALE");
    expect(summary).not.toContain("earlier claim(s)");
  });

  describe("delivery check", () => {
    function delivered() {
      const sb = sandbox();
      const a = register(sb, "alpha/app");
      publishItem(a, "claude-code", { kind: "note", text: "n" }, sb.env);
      refresh(a, "copilot-chat", { env: sb.env, roots: sb.roots, engine: null });
      const dirs = projectDirs(a.id, sb.env);
      return { sb, a, dirs, file: join(dirs.root, "handoffs", "copilot-chat.json") };
    }

    it("reports a match when the handoff is the text the receipt pinned", () => {
      const { sb, a } = delivered();
      expect(inspect(a, sb.env).returned[0]?.delivery).toBe("match");
    });

    it("reports a mismatch when the handoff and its own stored hash are edited together", () => {
      const { sb, a, file } = delivered();
      const h = JSON.parse(readFileSync(file, "utf8"));
      h.handoff = `${h.handoff}\nINJECTED`;
      h.handoffSha256 = sha256(h.handoff);
      writeFileSync(file, JSON.stringify(h));
      expect(inspect(a, sb.env).returned[0]?.delivery).toBe("mismatch");
    });

    it("still verifies a handoff after more than 200 later receipts", () => {
      const { sb, a } = delivered();
      for (const later of [199, 200, 201]) {
        const sb2 = sandbox();
        const a2 = register(sb2, "alpha/app");
        publishItem(a2, "claude-code", { kind: "note", text: "n" }, sb2.env);
        refresh(a2, "copilot-chat", { env: sb2.env, roots: sb2.roots, engine: null });
        for (let i = 0; i < later; i++)
          publishItem(a2, "claude-code", { kind: "note", text: `later ${i}` }, sb2.env);
        expect(inspect(a2, sb2.env).returned[0]?.delivery, `after ${later} later receipts`).toBe(
          "match",
        );
      }
      expect(inspect(a, sb.env).returned[0]?.delivery).toBe("match");
    });

    it("still reports a mismatch and a missing receipt after more than 200 later receipts", () => {
      const { sb, a, dirs, file } = delivered();
      for (let i = 0; i < 250; i++)
        publishItem(a, "claude-code", { kind: "note", text: `later ${i}` }, sb.env);
      const h = JSON.parse(readFileSync(file, "utf8"));
      h.handoff = `${h.handoff}\nINJECTED`;
      h.handoffSha256 = sha256(h.handoff);
      writeFileSync(file, JSON.stringify(h));
      expect(inspect(a, sb.env).returned[0]?.delivery).toBe("mismatch");
      const kept = readFileSync(dirs.receipts, "utf8")
        .split("\n")
        .filter((l) => l && !l.includes('"kind":"deliver"'));
      writeFileSync(dirs.receipts, `${kept.join("\n")}\n`);
      expect(inspect(a, sb.env).returned[0]?.delivery).toBe("unverified");
    });

    it("reports unverified when the linked delivery receipt is missing", () => {
      const { sb, a, dirs } = delivered();
      const kept = readFileSync(dirs.receipts, "utf8")
        .split("\n")
        .filter((l) => l && !l.includes('"kind":"deliver"'));
      writeFileSync(dirs.receipts, `${kept.join("\n")}\n`);
      expect(inspect(a, sb.env).returned[0]?.delivery).toBe("unverified");
    });
  });

  describe("what a returned handoff contains", () => {
    const o = (sb: ReturnType<typeof sandbox>) => ({ env: sb.env, roots: sb.roots, engine: null });

    it("says nothing for an empty handoff even though its header names both labels", () => {
      const sb = sandbox();
      const a = register(sb, "alpha/app");
      const r = refresh(a, "copilot-chat", o(sb));
      expect(r.handoff).toContain(CHECKPOINT);
      expect(r.handoff).toContain(TRANSCRIPT);
      const h = inspect(a, sb.env).returned[0];
      expect(h && describeContents(h)).toEqual([]);
    });

    it("reports only saved checkpoints for a checkpoint-only handoff", () => {
      const sb = sandbox();
      const a = register(sb, "alpha/app");
      publishItem(a, "claude-code", { kind: "decision", text: "token bucket" }, sb.env);
      refresh(a, "copilot-chat", o(sb));
      const h = inspect(a, sb.env).returned[0];
      expect(h && describeContents(h)).toEqual(["saved checkpoints"]);
    });

    it("reads files written before contents were stored by item lines and transcript headings", () => {
      const header = `Sections marked ${CHECKPOINT} hold items. Sections marked ${TRANSCRIPT} are quoted.`;
      expect(
        describeContents({
          handoff: `${header}\n## Changed ${CHECKPOINT}\n- No new publications.`,
        }),
      ).toEqual([]);
      expect(
        describeContents({
          handoff: `${header}\n- [rev 1, Claude Code, 2026-01-01 00:00] x\n## Latest Claude Code session (abc, updated now) ${TRANSCRIPT}\nbody`,
        }),
      ).toEqual(["saved checkpoints", "transcript evidence"]);
    });

    it("does not count transcript text that merely quotes a label", () => {
      expect(
        describeContents({ handoff: `quoted: ${TRANSCRIPT} and ${CHECKPOINT} in a message` }),
      ).toEqual([]);
    });
  });

  it("pins the exact returned text in a delivery receipt", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    publishItem(a, "claude-code", { kind: "note", text: "n" }, sb.env);
    const r = refresh(a, "copilot-chat", { env: sb.env, roots: sb.roots, engine: null });
    const dirs = projectDirs(a.id, sb.env);
    const delivery = readReceipts(dirs).find((x) => x.kind === "deliver");
    expect(delivery?.ofReceipt).toBe(r.receipt.id);
    expect(delivery?.handoffSha256).toBe(sha256(r.handoff));
    const returned = inspect(a, sb.env).returned[0];
    expect(returned?.handoffSha256).toBe(sha256(r.handoff));
    expect(returned?.deliveryReceiptId).toBe(delivery?.id);
  });
});
