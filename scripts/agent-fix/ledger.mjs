// The audit ledger of one run, and the texts derived from it. It stores model ids, action SHAs,
// commit SHAs per round, verification results, findings, cost estimates and the final decision.
// Everything is passed through scrub() first; no prompts or model transcripts are stored.
import { validateAgainst } from "./config.mjs";

export const SECRET_PATTERNS = [
  /sk-ant-[A-Za-z0-9_-]{8,}/g,
  /AIza[0-9A-Za-z_-]{20,}/g,
  /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
];

export function scrub(text) {
  let s = String(text ?? "");
  for (const re of SECRET_PATTERNS) s = s.replace(re, "[redacted]");
  return s;
}

const scrubDeep = (v) =>
  typeof v === "string"
    ? scrub(v)
    : Array.isArray(v)
      ? v.map(scrubDeep)
      : v && typeof v === "object"
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrubDeep(x)]))
        : v;

/** Builds and validates the ledger. Throws if it does not match ledger.v1. */
export function buildLedger(input) {
  const ledger = scrubDeep({ version: 1, ...input });
  const errors = validateAgainst("ledger.v1", ledger);
  if (errors.length) throw new Error(`ledger does not match ledger.v1: ${errors.join("; ")}`);
  return ledger;
}

const short = (sha) => (sha ? sha.slice(0, 12) : "none");

export function renderComment(ledger) {
  const d = ledger.decision;
  const head = {
    pr_opened: `Pull request opened${d.pr ? `: #${d.pr}` : ""}.`,
    needs_human: "No approved fix after the allowed rounds; a person needs to take over.",
    rejected: "Rejected before review.",
    failed_closed: "Stopped without a pull request (failed closed).",
    cancelled: "Cancelled.",
  }[d.outcome];
  const rows = ledger.rounds.map((r) => {
    const checks = Object.entries(r.verify.checks)
      .map(([k, v]) => `${k} ${v}`)
      .join(", ");
    const open = (r.findings ?? []).filter((f) => f.status === "open").length;
    return `| ${r.round} | ${short(r.head_sha)} | ${r.changed_files ?? "-"} files, ${r.changed_lines ?? "-"} lines | ${r.verify.passed ? "passed" : "failed"}${checks ? ` (${checks})` : ""} | ${r.review_status}, ${open} open | ${r.cost_estimate_usd == null ? "-" : `$${r.cost_estimate_usd.toFixed(2)}`} |`;
  });
  return scrub(
    [
      `**agent-fix:** ${head}`,
      "",
      `Reason: ${d.reason}`,
      "",
      `Fixer \`${ledger.models.fixer.id}\`, Reviewer \`${ledger.models.reviewer.id}\`, base \`${short(ledger.base_sha)}\`, run ${ledger.run.id}.`,
      ...(rows.length
        ? [
            "",
            "| Round | Commit | Size | Verify | Review | Est. cost |",
            "| --- | --- | --- | --- | --- | --- |",
            ...rows,
          ]
        : []),
      "",
      "The full ledger is attached to the run as the `agent-fix-ledger` artifact. Nothing here was merged; a person must review.",
    ].join("\n"),
  );
}

export function renderPrBody(ledger) {
  const last = ledger.rounds.at(-1);
  const minors = (last?.findings ?? []).filter((f) => f.severity === "minor");
  return scrub(
    [
      "## What and why",
      "",
      `Automated fix proposed by the agent-fix pipeline for the issue below. Reviewed by a different model family before this pull request was opened; a person must still review and merge it.`,
      "",
      `Fixes #${ledger.issue}`,
      "",
      "## Review",
      "",
      `- Fixer: \`${ledger.models.fixer.id}\`. Reviewer: \`${ledger.models.reviewer.id}\`.`,
      `- Rounds used: ${ledger.rounds.length}. Approved commit: \`${last?.head_sha}\` on base \`${short(ledger.base_sha)}\`.`,
      `- Deterministic verification: ${last?.verify.passed ? "passed" : "failed"}${
        last
          ? ` (${Object.entries(last.verify.checks)
              .map(([k, v]) => `${k} ${v}`)
              .join(", ")})`
          : ""
      }.`,
      "",
      minors.length
        ? [
            "## Minor findings (not blocking)",
            "",
            ...minors.map((f) => `- ${f.id} \`${f.path}\`: ${f.claim}`),
          ].join("\n")
        : "## Minor findings\n\nNone.",
      "",
      `Run ${ledger.run.id}; ledger artifact \`agent-fix-ledger\`.`,
    ].join("\n"),
  );
}
