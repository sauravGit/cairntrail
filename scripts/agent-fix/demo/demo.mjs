#!/usr/bin/env node
// Replays the pipeline's trusted decision steps (gate, policy, decide, next) on mocked model
// outputs, by calling the real CLI the workflows call. No model is contacted and nothing here
// is a live run. Used to record the docs animation: `vhs scripts/agent-fix/demo/demo.tape`.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = new URL("../cli.mjs", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "agent-fix-demo-"));
const fast = process.env.DEMO_FAST === "1";
const c = (n, s) => `\x1b[${n}m${s}\x1b[0m`;
const dim = (s) => c(2, s);
const pause = (ms) => (fast ? 0 : Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms));
const say = (s = "") => {
  console.log(s);
  pause(350);
};
const step = (who, s) => say(`${c(36, who.padEnd(9))} ${s}`);

function cliRun(args, env = {}) {
  const out = join(dir, `out-${Math.random().toString(36).slice(2)}`);
  writeFileSync(out, "");
  const r = spawnSync(process.execPath, [cli, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env, GITHUB_OUTPUT: out },
  });
  const o = Object.fromEntries(
    readFileSync(out, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
  );
  return { ...o, status: r.status };
}
const file = (n, v) => {
  const p = join(dir, n);
  writeFileSync(p, typeof v === "string" ? v : JSON.stringify(v));
  return p;
};
const patchFor = (path, add) =>
  `diff --git a/${path} b/${path}\nindex 1111111..2222222 100644\n--- a/${path}\n+++ b/${path}\n@@ -1,1 +1,${add + 1} @@\n x\n${Array.from({ length: add }, (_, i) => `+line ${i}`).join("\n")}\n`;
const HEAD1 = "1".repeat(40);
const HEAD2 = "2".repeat(40);
const finding = (status) => ({
  id: "F1",
  severity: "blocker",
  path: "packages/core/src/ledger.ts",
  claim: "Empty input is not handled and throws",
  evidence: "ledger.ts line 12 reads input[0] without a length check",
  status,
});
const review = (head, round, verdict, findings) =>
  JSON.stringify({ head_sha: head, round, verdict, findings });

say(c(1, "Scenario 1: a maintainer labels issue #42 'minor'"));
say(dim("model outputs below are mocked; the checks are the real pipeline code"));
say();
const g = cliRun(["gate"], {
  EVENT_ACTION: "labeled",
  EVENT_LABEL: "minor",
  ISSUE_LABELS: '["bug","minor"]',
  ISSUE_STATE: "open",
  IS_PR: "false",
  ACTOR_PERMISSION: "write",
});
step(
  "gate",
  `${g.allowed === "true" ? c(32, "allowed") : c(31, "refused")}  labeler has write access, issue open, no security label`,
);

const verify = file("verify.json", { passed: true, checks: {} });
const p1 = file("p1.diff", patchFor("packages/core/src/ledger.ts", 12));
const pol1 = cliRun(["policy", "--patch", p1, "--out", file("pol1.json", "")]);
say();
step("round 1", dim("Fixer proposes a patch [mock]"));
step(
  "policy",
  `${c(32, "ok")}  ${pol1.changed_files} file, ${pol1.changed_lines} lines (caps 7 files, 300 lines), no protected paths`,
);
step("verify", `${c(32, "passed")}  lint, typecheck, build, tests [mock]`);
step("reviewer", dim("Gemini reads the diff with fresh context [mock]"));
const r1 = file("r1.json", review(HEAD1, 1, "request_changes", [finding("open")]));
const d1 = cliRun([
  "decide",
  "--review",
  r1,
  "--head",
  HEAD1,
  "--round",
  "1",
  "--verify",
  verify,
  "--out",
  file("d1.json", ""),
]);
const dec1 = file("d1b.json", JSON.parse(readFileSync(join(dir, "d1.json"), "utf8") || "{}"));
step(
  "decide",
  `${c(33, d1.outcome)}  ${d1.open_blocking} open blocker: "Empty input is not handled"`,
);
const n1 = cliRun([
  "next",
  "--policy",
  file("pp1.json", { ok: true }),
  "--decision",
  dec1,
  "--round",
  "1",
  "--reviewer-ran",
  "true",
  "--out",
  file("n1.json", ""),
]);
step("next", `${c(33, n1.action)}  no pull request yet`);

say();
const p2 = file("p2.diff", patchFor("packages/core/src/ledger.ts", 16));
step("round 2", dim("Fixer addresses the finding; Reviewer sees only its id-keyed answer [mock]"));
step("verify", `${c(32, "passed")} [mock]`);
const r2 = file("r2.json", review(HEAD2, 2, "approve", [finding("resolved")]));
cliRun(["policy", "--patch", p2, "--out", file("pol2.json", "")]);
const d2 = cliRun([
  "decide",
  "--review",
  r2,
  "--head",
  HEAD2,
  "--round",
  "2",
  "--verify",
  verify,
  "--prior",
  file("prior.json", [finding("open")]),
  "--out",
  file("d2.json", ""),
]);
const dec2 = file("d2b.json", JSON.parse(readFileSync(join(dir, "d2.json"), "utf8") || "{}"));
step(
  "decide",
  `${c(32, d2.outcome)}  F1 resolved by the Reviewer, verdict bound to commit ${HEAD2.slice(0, 7)}`,
);
const n2 = cliRun([
  "next",
  "--policy",
  file("pp2.json", { ok: true }),
  "--decision",
  dec2,
  "--round",
  "2",
  "--reviewer-ran",
  "true",
  "--out",
  file("n2.json", ""),
]);
step("next", `${c(32, n2.action)}  App token pushes agent/fix-42 and opens a pull request`);
step("human", c(1, "a person reviews and merges. The workflow never does."));

say();
say(c(1, "Scenario 2: the patch touches .github/workflows"));
const bad = file("bad.diff", patchFor(".github/workflows/release.yml", 3));
const pb = cliRun(["policy", "--patch", bad, "--out", file("polb.json", "")]);
step(
  "policy",
  `${pb.policy_ok === "true" ? c(32, "ok") : c(31, "rejected")}  protected path, no review is even requested`,
);
const nb = cliRun([
  "next",
  "--policy",
  join(dir, "polb.json"),
  "--decision",
  file("db.json", { outcome: "invalid" }),
  "--round",
  "1",
  "--reviewer-ran",
  "false",
  "--out",
  file("nb.json", ""),
]);
step("next", `${c(31, nb.action)}  issue gets a comment, no branch, no pull request`);

say();
say(c(1, "Scenario 3: the Reviewer is unavailable"));
const nu = cliRun([
  "next",
  "--policy",
  file("ppu.json", { ok: true }),
  "--decision",
  file("du.json", { outcome: "invalid" }),
  "--round",
  "1",
  "--reviewer-ran",
  "false",
  "--out",
  file("nu.json", ""),
]);
step("next", `${c(31, nu.action)}  no fallback model, issue labelled needs-human`);
say();
