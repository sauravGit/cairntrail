import { describe, expect, it } from "vitest";
import type { Engine } from "../src/engine.js";
import { latestByHarness, refresh, TRANSCRIPT } from "../src/service.js";
import { register, sandbox } from "./helpers.js";

type Row = { id: string; harness: string; updated: string };

/** A stand-in engine that lists sessions newest first and caps the list, as the real one does. */
function fakeEngine(rows: Row[]): Engine {
  return {
    index: () => "",
    last: (n = 20) => rows.slice(0, n),
    handoff: (id: string) => `MARKER-${id}`,
  } as unknown as Engine;
}

/** One old Copilot session behind `newer` newer Claude sessions. */
function history(newer: number): Row[] {
  const rows: Row[] = [];
  for (let i = newer; i > 0; i--)
    rows.push({
      id: `claude-${i}`,
      harness: "claude",
      updated: `2026-01-${String(i).padStart(2, "0")}`,
    });
  rows.push({ id: "copilot-old", harness: "copilot-chat", updated: "2025-12-01" });
  return rows;
}

describe("the latest session of each agent", () => {
  for (const newer of [0, 9, 10, 11, 25, 200]) {
    it(`is found behind ${newer} newer sessions of the other agent`, () => {
      const found = latestByHarness(fakeEngine(history(newer)), ["claude", "copilot-chat"]);
      expect(found.get("copilot-chat")?.id).toBe("copilot-old");
      if (newer > 0) expect(found.get("claude")?.id).toBe(`claude-${newer}`);
    });

    it(`reaches the handoff section behind ${newer} newer sessions`, () => {
      const sb = sandbox();
      const a = register(sb, "alpha/app");
      const r = refresh(a, "claude-code", {
        env: sb.env,
        roots: sb.roots,
        engine: fakeEngine(history(newer)),
      });
      expect(r.handoff).toContain("MARKER-copilot-old");
      expect(r.handoff).toContain(`Latest Copilot Chat session`);
      expect(r.handoff).toContain(TRANSCRIPT);
    });
  }

  it("stops when the index is exhausted and one harness has no sessions", () => {
    const rows = history(30).filter((r) => r.harness === "claude");
    const found = latestByHarness(fakeEngine(rows), ["claude", "copilot-chat"]);
    expect(found.has("copilot-chat")).toBe(false);
    expect(found.get("claude")?.id).toBe("claude-30");
  });
});
