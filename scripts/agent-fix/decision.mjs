// Turns the Reviewer's raw output into a decision. The Reviewer is a different model than the
// Fixer and sees fresh context each round; its output is still validated as untrusted input.
// Approval needs every one of: valid JSON matching the published schema, the exact commit and
// round being reviewed, a passing deterministic verify, and no open blocking finding.
import { validateAgainst } from "./config.mjs";

const FENCE = /^```(?:json)?\s*\n([\s\S]*?)\n```$/;

/** Accepts the JSON object alone, or wrapped in exactly one code fence. */
export function parseReview(raw) {
  if (typeof raw !== "string" || !raw.trim()) return { error: "empty reviewer output" };
  let text = raw.trim();
  const fenced = FENCE.exec(text);
  if (fenced) text = fenced[1].trim();
  let value;
  try {
    value = JSON.parse(text);
  } catch (e) {
    return { error: `reviewer output is not JSON: ${e.message}` };
  }
  const errors = validateAgainst("review.v1", value);
  return errors.length
    ? { error: `reviewer output fails the schema: ${errors.join("; ")}` }
    : { review: value };
}

const isBlocking = (f, config) => config.blocking_severities.includes(f.severity);

/**
 * Findings carry across rounds by id. A blocking finding from an earlier round that the new
 * review does not mention stays open: only the Reviewer can resolve a finding, and silence is
 * not resolution.
 * @param {{id:string,severity:string,status:string}[]} prior findings after the previous round
 * @param {{id:string,severity:string,status:string}[]} current findings from this round's review
 */
export function mergeFindings(prior, current, config) {
  const byId = new Map(current.map((f) => [f.id, f]));
  const merged = [...current];
  const unaccounted = [];
  for (const p of prior) {
    if (byId.has(p.id)) continue;
    if (p.status === "open" && isBlocking(p, config)) {
      merged.push({ ...p, status: "open" });
      unaccounted.push(p.id);
    } else merged.push(p);
  }
  return { findings: merged, unaccounted };
}

/**
 * @param {object} input
 * @param {string|null} input.reviewText raw Reviewer output, null when the Reviewer did not run
 * @param {{headSha: string, round: number}} input.expected the commit and round under review
 * @param {boolean} input.verifyPassed result of the deterministic verify job
 * @param {object[]} input.prior findings after the previous round
 * @param {object} input.config validated agent-fix config
 * @returns {{outcome: "approve"|"request_changes"|"invalid", reasons: string[], findings: object[], openBlocking: object[]}}
 */
export function decide({ reviewText, expected, verifyPassed, prior = [], config }) {
  const reasons = [];
  if (!verifyPassed) {
    return {
      outcome: "request_changes",
      reasons: ["deterministic verification failed"],
      findings: prior,
      openBlocking: prior.filter((f) => f.status === "open" && isBlocking(f, config)),
    };
  }
  const parsed = parseReview(reviewText);
  if (parsed.error)
    return { outcome: "invalid", reasons: [parsed.error], findings: prior, openBlocking: [] };
  const { review } = parsed;
  if (review.head_sha !== expected.headSha)
    reasons.push(`stale verdict: reviewed ${review.head_sha}, proposed ${expected.headSha}`);
  if (review.round !== expected.round)
    reasons.push(`wrong round: verdict is for round ${review.round}, expected ${expected.round}`);
  if (reasons.length) return { outcome: "invalid", reasons, findings: prior, openBlocking: [] };

  const { findings, unaccounted } = mergeFindings(prior, review.findings, config);
  const openBlocking = findings.filter((f) => f.status === "open" && isBlocking(f, config));
  if (unaccounted.length)
    reasons.push(
      `earlier blocking findings not re-evaluated by the Reviewer: ${unaccounted.join(", ")}`,
    );
  if (review.verdict === "approve" && openBlocking.length)
    reasons.push(
      `verdict is approve but blocking findings are open: ${openBlocking.map((f) => f.id).join(", ")}`,
    );
  if (review.verdict === "request_changes" && !openBlocking.length)
    reasons.push("verdict requests changes with no open blocking finding");
  const approve = review.verdict === "approve" && openBlocking.length === 0 && !unaccounted.length;
  return { outcome: approve ? "approve" : "request_changes", reasons, findings, openBlocking };
}

/**
 * The Fixer's per-finding answers, reduced to what the Reviewer may see: an id of a finding that
 * is open, a kind, and capped evidence. Everything else the Fixer wrote is dropped (goldfish rule).
 */
export function sanitizeAnswers(raw, priorFindings) {
  let value;
  try {
    value = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const open = new Set(priorFindings.filter((f) => f.status === "open").map((f) => f.id));
  const seen = new Set();
  const out = [];
  for (const a of value) {
    if (!a || typeof a !== "object" || !open.has(a.id) || seen.has(a.id)) continue;
    if (a.kind !== "changed" && a.kind !== "disputed") continue;
    seen.add(a.id);
    out.push({ id: a.id, kind: a.kind, evidence: String(a.evidence ?? "").slice(0, 1500) });
  }
  return out;
}
