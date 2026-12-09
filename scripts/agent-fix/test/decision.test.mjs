import { describe, expect, it } from "vitest";
import { decide, mergeFindings, parseReview } from "../decision.mjs";
import { afterRound } from "../orchestrate.mjs";
import { config, finding, HEAD, review } from "./helpers.mjs";

const base = { expected: { headSha: HEAD, round: 1 }, verifyPassed: true, prior: [], config };

describe("decision", () => {
  it("approves a clean fix in round one", () => {
    const d = decide({ ...base, reviewText: review() });
    expect(d.outcome).toBe("approve");
    expect(
      afterRound({ round: 1, policyOk: true, reviewerRan: true, outcome: d.outcome }, config)
        .action,
    ).toBe("publish");
  });

  it("accepts the verdict wrapped in one code fence, nothing else", () => {
    expect(parseReview(`\`\`\`json\n${review()}\n\`\`\``).review.verdict).toBe("approve");
    expect(parseReview(`Here you go: ${review()}`).error).toMatch(/not JSON/);
    expect(parseReview(`\`\`\`json\n${review()}\n\`\`\`\nextra`).error).toMatch(/not JSON/);
  });

  it("a legitimate blocking finding in round 1 is resolved by the Reviewer in round 2", () => {
    const r1 = decide({
      ...base,
      reviewText: review({ verdict: "request_changes", findings: [finding()] }),
    });
    expect(r1.outcome).toBe("request_changes");
    expect(r1.openBlocking).toHaveLength(1);
    expect(
      afterRound({ round: 1, policyOk: true, reviewerRan: true, outcome: r1.outcome }, config)
        .action,
    ).toBe("next_round");

    const head2 = "b".repeat(40);
    const r2 = decide({
      reviewText: review({
        head_sha: head2,
        round: 2,
        findings: [finding({ status: "resolved" })],
      }),
      expected: { headSha: head2, round: 2 },
      verifyPassed: true,
      prior: r1.findings,
      config,
    });
    expect(r2.outcome).toBe("approve");
  });

  it("silence does not resolve a blocking finding", () => {
    const head2 = "b".repeat(40);
    const d = decide({
      reviewText: review({ head_sha: head2, round: 2 }),
      expected: { headSha: head2, round: 2 },
      verifyPassed: true,
      prior: [finding()],
      config,
    });
    expect(d.outcome).toBe("request_changes");
    expect(d.reasons.join()).toMatch(/not re-evaluated/);
  });

  it("an unresolved blocking finding after round 3 sends the issue to a human", () => {
    let prior = [];
    for (const round of [1, 2, 3]) {
      const headSha = String(round).repeat(40);
      const d = decide({
        reviewText: review({
          head_sha: headSha,
          round,
          verdict: "request_changes",
          findings: [finding({ severity: "major" })],
        }),
        expected: { headSha, round },
        verifyPassed: true,
        prior,
        config,
      });
      prior = d.findings;
      const next = afterRound(
        { round, policyOk: true, reviewerRan: true, outcome: d.outcome },
        config,
      );
      expect(next.action).toBe(round < 3 ? "next_round" : "needs_human");
    }
  });

  it("minor findings do not block approval", () => {
    const d = decide({
      ...base,
      reviewText: review({ findings: [finding({ severity: "minor" })] }),
    });
    expect(d.outcome).toBe("approve");
  });

  it("approve with an open blocking finding is not an approval", () => {
    const d = decide({ ...base, reviewText: review({ findings: [finding()] }) });
    expect(d.outcome).toBe("request_changes");
  });

  it("a stale verdict for another commit or round is invalid, never approval", () => {
    const stale = decide({ ...base, reviewText: review({ head_sha: "c".repeat(40) }) });
    expect(stale.outcome).toBe("invalid");
    expect(stale.reasons.join()).toMatch(/stale verdict/);
    const wrongRound = decide({ ...base, reviewText: review({ round: 2 }) });
    expect(wrongRound.outcome).toBe("invalid");
    expect(
      afterRound({ round: 1, policyOk: true, reviewerRan: true, outcome: "invalid" }, config)
        .action,
    ).toBe("fail_closed");
  });

  it("malformed, missing and extra-field output is invalid", () => {
    for (const text of [
      null,
      "",
      "{",
      "[]",
      review({ extra: 1 }),
      review({ verdict: "maybe" }),
      review({ head_sha: "xyz" }),
    ]) {
      const raw =
        typeof text === "string" && text.startsWith("{") && text.length > 2
          ? JSON.stringify({ ...JSON.parse(text) })
          : text;
      expect(decide({ ...base, reviewText: raw }).outcome).toBe("invalid");
    }
  });

  it("failed verification asks for changes without trusting any review", () => {
    const d = decide({ ...base, verifyPassed: false, reviewText: review() });
    expect(d.outcome).toBe("request_changes");
    expect(
      afterRound({ round: 1, policyOk: true, reviewerRan: false, outcome: d.outcome }, config)
        .action,
    ).toBe("next_round");
    expect(
      afterRound({ round: 3, policyOk: true, reviewerRan: false, outcome: d.outcome }, config)
        .action,
    ).toBe("needs_human");
  });

  it("an unavailable Reviewer fails closed, with no fallback", () => {
    const r = afterRound(
      { round: 1, policyOk: true, reviewerRan: false, outcome: "invalid" },
      config,
    );
    expect(r.action).toBe("fail_closed");
    expect(r.reason).toMatch(/no fallback/);
  });

  it("a policy violation rejects regardless of the review", () => {
    expect(
      afterRound({ round: 1, policyOk: false, reviewerRan: true, outcome: "approve" }, config)
        .action,
    ).toBe("reject");
  });

  it("mergeFindings keeps resolved and minor priors without re-opening them", () => {
    const { findings, unaccounted } = mergeFindings(
      [finding({ id: "F1", status: "resolved" }), finding({ id: "F2", severity: "minor" })],
      [],
      config,
    );
    expect(unaccounted).toEqual([]);
    expect(findings).toHaveLength(2);
  });
});

import { sanitizeAnswers } from "../decision.mjs";
import { findSecrets } from "../policy.mjs";

describe("answers and secret scan", () => {
  it("keeps only id-keyed answers to open findings, capped, and drops everything else", () => {
    const prior = [finding({ id: "F1" }), finding({ id: "F2", status: "resolved" })];
    const raw = JSON.stringify([
      {
        id: "F1",
        kind: "disputed",
        evidence: "x".repeat(5000),
        reasoning: "hidden chain of thought",
      },
      { id: "F2", kind: "changed", evidence: "already resolved" },
      { id: "F9", kind: "changed", evidence: "unknown id" },
      { id: "F1", kind: "changed", evidence: "duplicate" },
      { id: "F1", kind: "other", evidence: "bad kind" },
      "junk",
    ]);
    const out = sanitizeAnswers(raw, prior);
    expect(out).toEqual([{ id: "F1", kind: "disputed", evidence: "x".repeat(1500) }]);
    expect(sanitizeAnswers("not json", prior)).toEqual([]);
    expect(sanitizeAnswers('{"a":1}', prior)).toEqual([]);
  });

  it("flags secret-looking values only on added lines", () => {
    const patch = [
      "diff --git a/a.ts b/a.ts",
      "--- a/a.ts",
      "+++ b/a.ts",
      "@@ -1,1 +1,2 @@",
      '-const old = "sk-ant-abcdefghijklmnop";',
      '+const key = "AIzaSyA1234567890abcdefghijklmnop";',
      "",
    ].join("\n");
    const hits = findSecrets(patch);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ kind: "secret", path: "a.ts" });
    expect(findSecrets("+++ b/x\n+const ok = 1;\n")).toEqual([]);
  });
});
