#!/usr/bin/env node
import { createHash } from "node:crypto";
// Command line entry used by the agent-fix workflows' trusted jobs. Inputs arrive as files and
// flags, never interpolated into shell. Results are written to $GITHUB_OUTPUT (when set) and
// to the file named by --out. Always run from a checkout of the base branch, never from a
// directory the patch has touched.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { loadConfig } from "./config.mjs";
import { decide, sanitizeAnswers } from "./decision.mjs";
import { evaluateGate } from "./gate.mjs";
import { buildLedger, renderComment, renderPrBody } from "./ledger.mjs";
import { afterRound } from "./orchestrate.mjs";
import { analyzePatch } from "./patch.mjs";
import { evaluatePolicy, findSecrets } from "./policy.mjs";
import { fixerPrompt, newNonce, reviewerPrompt } from "./prompts.mjs";

const { positionals, values: v } = parseArgs({
  allowPositionals: true,
  options: {
    config: { type: "string" },
    out: { type: "string" },
    patch: { type: "string" },
    issue: { type: "string" },
    review: { type: "string" },
    head: { type: "string" },
    round: { type: "string" },
    verify: { type: "string" },
    prior: { type: "string" },
    policy: { type: "string" },
    decision: { type: "string" },
    "reviewer-ran": { type: "string" },
    answers: { type: "string" },
    rationale: { type: "string" },
    "verify-log": { type: "string" },
    in: { type: "string" },
  },
});

const config = loadConfig(v.config);
const readJson = (p, fallback) => {
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return fallback;
  }
};
const readText = (p) => {
  try {
    return readFileSync(p, "utf8");
  } catch {
    return "";
  }
};

/** Writes a single-line, newline-free value to $GITHUB_OUTPUT. */
function output(name, value) {
  const s = String(value).replace(/[\r\n]+/g, " ");
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${s}\n`);
  else console.log(`${name}=${s}`);
}
const emit = (obj) => {
  if (v.out) writeFileSync(v.out, `${JSON.stringify(obj, null, 2)}\n`);
};

const commands = {
  "config-outputs"() {
    output("fixer_model", config.models.fixer.id);
    output("fixer_max_turns", config.models.fixer.max_turns);
    output("fixer_max_budget", config.models.fixer.max_budget_usd);
    output("reviewer_model", config.models.reviewer.id);
    output("max_rounds", config.limits.max_rounds);
    output("branch_prefix", config.branch_prefix);
    output("trigger_label", config.trigger_label);
    output("needs_human_label", config.needs_human_label);
    output("pr_label", config.pr_label);
  },

  gate() {
    const e = process.env;
    const r = evaluateGate(
      {
        action: e.EVENT_ACTION ?? "",
        label: e.EVENT_LABEL ?? "",
        issueLabels: JSON.parse(e.ISSUE_LABELS || "[]"),
        state: e.ISSUE_STATE ?? "",
        isPullRequest: e.IS_PR === "true",
        actorPermission: e.ACTOR_PERMISSION ?? "",
      },
      config,
    );
    output("allowed", r.allowed);
    output("comment", r.comment);
    output("reason", r.reason);
    emit(r);
  },

  /** Path policy and size caps from the patch text only. */
  policy() {
    const text = readText(v.patch);
    const analysis = analyzePatch(text);
    const result = evaluatePolicy(analysis, config);
    result.violations.push(...findSecrets(text));
    result.ok = result.violations.length === 0;
    const summary = {
      ok: result.ok,
      violations: result.violations,
      changed_files: analysis.changedFiles,
      changed_lines: analysis.changedLines,
      patch_sha256: createHash("sha256").update(text).digest("hex"),
    };
    output("policy_ok", result.ok);
    output("changed_files", analysis.changedFiles);
    output("changed_lines", analysis.changedLines);
    output("patch_sha256", summary.patch_sha256);
    emit(summary);
  },

  prompt() {
    const kind = positionals[1];
    const issue = readJson(v.issue, {});
    const round = Number(v.round);
    const prior = readJson(v.prior, []);
    const nonce = newNonce();
    let text;
    if (kind === "fixer") {
      text = fixerPrompt({
        issue,
        round,
        openFindings: prior.filter((f) => f.status === "open"),
        verifyLog: readText(v["verify-log"]),
        rationalePath: v.rationale,
        config,
        nonce,
      });
    } else if (kind === "reviewer") {
      text = reviewerPrompt({
        issue,
        diff: readText(v.patch),
        headSha: v.head,
        round,
        priorFindings: prior,
        responses: readJson(v.answers, []),
        verifySummary: readText(v["verify-log"]),
        config,
        nonce,
      });
    } else throw new Error("prompt needs fixer or reviewer");
    writeFileSync(v.out, text);
  },

  /** Reduces the Fixer's rationale file to the id-keyed answers the Reviewer may see. */
  answers() {
    const answers = sanitizeAnswers(readText(v.in), readJson(v.prior, []));
    output("answer_count", answers.length);
    writeFileSync(v.out, `${JSON.stringify(answers, null, 2)}\n`);
  },

  /** One round's record for the ledger, from the files the jobs produced. */
  "round-record"() {
    const policy = readJson(v.policy, {});
    const decision = readJson(v.decision, { findings: [] });
    const verify = readJson(v.verify, { passed: false, checks: {} });
    const exec = readJson(v.in, null);
    const result = Array.isArray(exec) ? exec.findLast((m) => m?.type === "result") : null;
    const status =
      v["reviewer-ran"] !== "true"
        ? "not_run"
        : decision.outcome === "approve"
          ? "approved"
          : decision.outcome === "invalid"
            ? "invalid"
            : "changes_requested";
    emit({
      round: Number(v.round),
      head_sha: v.head || null,
      patch_sha256: policy.patch_sha256 ?? null,
      changed_files: policy.changed_files ?? 0,
      changed_lines: policy.changed_lines ?? 0,
      verify: { passed: verify.passed === true, checks: verify.checks ?? {} },
      review_status: status,
      findings: decision.findings ?? [],
      cost_estimate_usd: typeof result?.total_cost_usd === "number" ? result.total_cost_usd : null,
    });
  },

  decide() {
    const verify = readJson(v.verify, { passed: false });
    const noReview = !v.review;
    const d = decide({
      reviewText: noReview ? null : readText(v.review),
      expected: { headSha: v.head, round: Number(v.round) },
      verifyPassed: verify.passed === true,
      prior: readJson(v.prior, []),
      config,
    });
    output("outcome", d.outcome);
    output("open_blocking", d.openBlocking.length);
    emit(d);
  },

  /** Tells the workflow what to do next. */
  next() {
    const policy = readJson(v.policy, { ok: false });
    const decision = readJson(v.decision, { outcome: "invalid" });
    const r = afterRound(
      {
        round: Number(v.round),
        policyOk: policy.ok === true,
        reviewerRan: v["reviewer-ran"] === "true",
        outcome: decision.outcome,
      },
      config,
    );
    output("action", r.action);
    output("reason", r.reason);
    emit(r);
  },

  ledger() {
    const ledger = buildLedger(readJson(v.in, {}));
    writeFileSync(v.out, `${JSON.stringify(ledger, null, 2)}\n`);
    writeFileSync(`${v.out}.comment.md`, renderComment(ledger));
    writeFileSync(`${v.out}.pr-body.md`, renderPrBody(ledger));
  },
};

const name = positionals[0];
if (!commands[name]) {
  console.error(`usage: cli.mjs ${Object.keys(commands).join("|")} [flags]`);
  process.exit(2);
}
try {
  commands[name]();
} catch (e) {
  console.error(`agent-fix ${name} failed: ${e.message}`);
  process.exit(1);
}
