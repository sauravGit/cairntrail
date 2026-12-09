// What to do after a round. The workflow calls this (through cli.mjs) and gates the next
// round and the publisher on the answer, so the control flow is tested here, not only in YAML.

/**
 * @param {object} s
 * @param {number} s.round round just finished (1-based)
 * @param {boolean} s.policyOk patch passed path policy and size caps
 * @param {boolean} s.reviewerRan false when the Reviewer was unavailable or never started
 * @param {"approve"|"request_changes"|"invalid"} s.outcome from decide()
 * @param {object} config
 * @returns {{action: "publish"|"next_round"|"needs_human"|"reject"|"fail_closed", reason: string}}
 */
export function afterRound({ round, policyOk, reviewerRan, outcome }, config) {
  if (!policyOk)
    return { action: "reject", reason: "the patch breaks the path policy or size caps" };
  if (outcome === "request_changes" && !reviewerRan)
    return round < config.limits.max_rounds
      ? { action: "next_round", reason: "deterministic verification failed" }
      : { action: "needs_human", reason: "verification still failing after the last round" };
  if (!reviewerRan)
    return {
      action: "fail_closed",
      reason: "the Reviewer model was unavailable; no fallback is used",
    };
  if (outcome === "invalid")
    return {
      action: "fail_closed",
      reason: "the Reviewer's verdict was malformed, stale or for the wrong round",
    };
  if (outcome === "approve") return { action: "publish", reason: "approved by the Reviewer" };
  return round < config.limits.max_rounds
    ? { action: "next_round", reason: "the Reviewer requested changes" }
    : {
        action: "needs_human",
        reason: `blocking findings still open after round ${config.limits.max_rounds}`,
      };
}
