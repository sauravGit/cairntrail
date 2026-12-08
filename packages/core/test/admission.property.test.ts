import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { decideAdmission, type ScopeSignals } from "../src/admission.js";
import type { ProjectRecord } from "../src/contracts.js";

const projects: ProjectRecord[] = [
  { id: "a", name: "app", root: "/w/alpha/app", registeredAt: "" },
  { id: "b", name: "app", root: "/w/beta/app", registeredAt: "" },
  { id: "c", name: "tool", root: "/w/gamma/tool", registeredAt: "" },
];
const [A] = projects as [ProjectRecord];

const pathArb = fc.oneof(
  fc.constantFrom("/w/alpha/app", "/w/alpha/app/src", "/w/alpha/app/src/deep/x"),
  fc.constantFrom("/w/beta/app", "/w/beta/app/lib", "/w/gamma/tool"),
  fc.constantFrom("/w", "/w/alpha", "/w/alpha/app-old", "/w/alpha/appx", "/elsewhere"),
);
const signalsArb: fc.Arbitrary<ScopeSignals> = fc.record({
  paths: fc.array(pathArb, { maxLength: 5 }),
  multiRoot: fc.boolean(),
  unparseable: fc.boolean(),
});
const inA = (p: string) => p === A.root || p.startsWith(`${A.root}/`);

describe("admission policy (property-based)", () => {
  it("admits iff every signal is inside the target, there is at least one, and the workspace is single-root", () => {
    fc.assert(
      fc.property(signalsArb, (s) => {
        const d = decideAdmission(s, projects, A);
        const expected = s.paths.length > 0 && !s.multiRoot && s.paths.every(inA);
        expect(d.status === "admitted").toBe(expected);
      }),
    );
  });

  it("never admits a session that touches any path outside the target", () => {
    fc.assert(
      fc.property(signalsArb, (s) => {
        fc.pre(s.paths.some((p) => !inA(p)));
        expect(decideAdmission(s, projects, A).status).not.toBe("admitted");
      }),
    );
  });

  it("quarantines (never rejects) sessions that touch the target together with anything else", () => {
    fc.assert(
      fc.property(signalsArb, (s) => {
        fc.pre(!s.multiRoot && s.paths.some(inA) && s.paths.some((p) => !inA(p)));
        expect(decideAdmission(s, projects, A)).toMatchObject({
          status: "quarantined",
          reason: "mixed-scope",
        });
      }),
    );
  });

  it("is independent of signal order and duplicates", () => {
    fc.assert(
      fc.property(signalsArb, (s) => {
        const a = decideAdmission(s, projects, A);
        const b = decideAdmission({ ...s, paths: [...s.paths, ...s.paths].reverse() }, projects, A);
        expect(b).toEqual(a);
      }),
    );
  });

  it("prefix-sharing siblings (app vs appx, app-old) never match", () => {
    for (const p of ["/w/alpha/appx", "/w/alpha/app-old"]) {
      expect(
        decideAdmission({ paths: [p], multiRoot: false, unparseable: false }, projects, A),
      ).toMatchObject({
        status: "rejected",
        reason: "unregistered",
      });
    }
  });

  it("names each non-admitted reason precisely", () => {
    const d = (paths: string[], extra: Partial<ScopeSignals> = {}) =>
      decideAdmission({ paths, multiRoot: false, unparseable: false, ...extra }, projects, A);
    expect(d([], { unparseable: true })).toMatchObject({
      status: "quarantined",
      reason: "unparseable",
    });
    expect(d(["/w/alpha/app"], { multiRoot: true })).toMatchObject({
      reason: "multi-root-workspace",
    });
    expect(d([])).toMatchObject({ status: "quarantined", reason: "no-scope-signal" });
    expect(d(["/w/beta/app"])).toMatchObject({
      status: "rejected",
      reason: "other-project",
      matched: ["b"],
    });
    expect(d(["/w/beta/app", "/elsewhere"])).toMatchObject({
      status: "rejected",
      reason: "unregistered",
    });
    expect(d(["/w/alpha/app/src"], { unparseable: true })).toMatchObject({ status: "admitted" });
  });

  it("never admits through ambiguous ownership (overlapping records) and reports what matched", () => {
    const nested: ProjectRecord[] = [
      ...projects,
      { id: "n", name: "src", root: "/w/alpha/app/src", registeredAt: "" },
    ];
    expect(
      decideAdmission(
        { paths: ["/w/alpha/app/src/x"], multiRoot: false, unparseable: false },
        nested,
        A,
      ).status,
    ).toBe("rejected");
    expect(
      decideAdmission(
        { paths: ["/w/alpha/app", "/w/beta/app"], multiRoot: false, unparseable: false },
        projects,
        A,
      ),
    ).toEqual({
      status: "quarantined",
      reason: "mixed-scope",
      matched: ["a", "b"],
    });
    expect(
      decideAdmission(
        { paths: ["/w/alpha/app"], multiRoot: false, unparseable: false },
        projects,
        A,
      ),
    ).toEqual({
      status: "admitted",
      reason: "in-scope",
      matched: ["a"],
    });
    for (const [extra, reason] of [
      [{ unparseable: true }, "unparseable"],
      [{ multiRoot: true }, "multi-root-workspace"],
      [{}, "no-scope-signal"],
    ] as const) {
      expect(
        decideAdmission({ paths: [], multiRoot: false, unparseable: false, ...extra }, projects, A),
      ).toEqual({ status: "quarantined", reason, matched: [] });
    }
  });
});
