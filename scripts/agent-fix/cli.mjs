#!/usr/bin/env node
import { createHash, randomBytes } from "node:crypto";
// Command line entry used by the agent-fix workflows' trusted jobs. Inputs arrive as files and
// flags, never interpolated into shell. Results are written to $GITHUB_OUTPUT (when set) and
// to the file named by --out. Always run from a checkout of the base branch, never from a
// directory the patch has touched.
import { appendFileSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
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
    dir: { type: "string" },
    states: { type: "string" },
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
/** Multi-line output with an unguessable delimiter, so the text cannot end its own value. */
function outputMultiline(name, value) {
  const delim = `af_${randomBytes(12).toString("hex")}`;
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `${name}<<${delim}\n${value}\n${delim}\n`);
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
    outputMultiline("prompt_text", text);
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

  /** Turns the verify job's step outcomes (env) into verify.json and the log for the next round. */
  "verify-record"() {
    const e = process.env;
    const map = (x) => (x === "success" ? "passed" : !x || x === "skipped" ? "skipped" : "failed");
    const checks = {
      policy: e.POLICY_OK === "true" ? "passed" : "failed",
      apply: map(e.COMMIT),
      install: map(e.INSTALL),
      lint: map(e.LINT),
      typecheck: map(e.TYPECHECK),
      build: map(e.BUILD),
      test: map(e.TEST),
    };
    const passed = Object.values(checks).every((c) => c === "passed");
    writeFileSync(`${v.dir}/verify.json`, JSON.stringify({ passed, checks }, null, 2));
    const logs = readdirSync(v.dir)
      .filter((f) => f.startsWith("log-"))
      .sort()
      .map((f) => `== ${f}\n${readFileSync(`${v.dir}/${f}`, "utf8")}`)
      .join("\n");
    writeFileSync(`${v.dir}/verify-log.txt`, logs.slice(-8000) || "no logs");
    output("proceed", e.POLICY_OK === "true" && e.COMMIT === "success" && passed);
  },

  findings() {
    const d = readJson(v.decision, { findings: [] });
    writeFileSync(v.out, JSON.stringify(d.findings ?? []));
  },

  /** Assembles the run ledger from the per-round state artifacts and the run's outcome (env). */
  "assemble-ledger"() {
    const e = process.env;
    const rounds = readdirSync(v.states)
      .filter((d) => /^af-state-\d+$/.test(d))
      .sort()
      .map((d) => readJson(`${v.states}/${d}/round.json`, null))
      .filter(Boolean);
    const outcomeOf = {
      publish: "pr_opened",
      needs_human: "needs_human",
      reject: "rejected",
      fail_closed: "failed_closed",
    };
    let outcome = outcomeOf[e.ACTION] ?? "failed_closed";
    let reason = e.REASON || "no decision was recorded";
    if (
      e.ACTION === "publish" &&
      e.PUBLISH_RESULT &&
      e.PUBLISH_RESULT !== "success" &&
      e.PUBLISH_RESULT !== "skipped"
    ) {
      outcome = "failed_closed";
      reason =
        "the publisher failed after approval; nothing was pushed or the pull request was not opened";
    }
    const pr = e.PR ? Number(e.PR) : null;
    const actions = {};
    for (const f of readdirSync(".github/workflows").filter((n) => n.startsWith("agent-fix"))) {
      for (const m of readFileSync(`.github/workflows/${f}`, "utf8").matchAll(
        /uses:\s+([\w.-]+\/[\w./-]+)@([0-9a-f]{40})/g,
      ))
        actions[m[1]] = m[2];
    }
    writeFileSync(
      v.out,
      JSON.stringify({
        issue: Number(e.ISSUE),
        run: { id: String(e.RUN_ID), attempt: Number(e.RUN_ATTEMPT || 1) },
        models: {
          fixer: { family: config.models.fixer.family, id: config.models.fixer.id },
          reviewer: { family: config.models.reviewer.family, id: config.models.reviewer.id },
        },
        actions,
        base_sha: e.BASE_SHA,
        rounds,
        decision: { outcome, reason, ...(pr ? { pr } : {}) },
      }),
    );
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
