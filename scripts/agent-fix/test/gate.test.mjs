import { describe, expect, it } from "vitest";
import { evaluateGate } from "../gate.mjs";
import { config } from "./helpers.mjs";

const ok = {
  action: "labeled",
  label: "minor",
  issueLabels: ["minor", "bug"],
  state: "open",
  isPullRequest: false,
  actorPermission: "write",
};

describe("gate", () => {
  it("lets a maintainer start a run", () => {
    expect(evaluateGate(ok, config).allowed).toBe(true);
    for (const p of ["admin", "maintain", "write"])
      expect(evaluateGate({ ...ok, actorPermission: p }, config).allowed).toBe(true);
  });

  it("ignores other labels without commenting", () => {
    const r = evaluateGate({ ...ok, label: "bug" }, config);
    expect(r).toMatchObject({ allowed: false, comment: false });
  });

  it("stops and explains when the person lacks write permission", () => {
    for (const p of ["read", "triage", "none", ""]) {
      const r = evaluateGate({ ...ok, actorPermission: p }, config);
      expect(r.allowed).toBe(false);
      expect(r.comment).toBe(true);
      expect(r.reason).toMatch(/write access is required/);
    }
  });

  it("refuses an issue that also has the security label", () => {
    const r = evaluateGate({ ...ok, issueLabels: ["minor", "security"] }, config);
    expect(r).toMatchObject({ allowed: false, comment: true });
    expect(r.reason).toMatch(/security/);
  });

  it("a removed label cancels instead of starting", () => {
    expect(evaluateGate({ ...ok, action: "unlabeled", issueLabels: [] }, config)).toMatchObject({
      allowed: false,
      comment: false,
    });
    expect(evaluateGate({ ...ok, issueLabels: ["bug"] }, config).allowed).toBe(false);
  });

  it("does not handle closed issues or pull requests", () => {
    expect(evaluateGate({ ...ok, state: "closed" }, config).allowed).toBe(false);
    expect(evaluateGate({ ...ok, isPullRequest: true }, config).allowed).toBe(false);
  });
});
