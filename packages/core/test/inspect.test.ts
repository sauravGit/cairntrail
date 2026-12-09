import { describe, expect, it } from "vitest";
import { CHECKPOINT, inspect, publishItem, refresh, TRANSCRIPT } from "../src/service.js";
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
