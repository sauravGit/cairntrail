// Eligibility of an issue event for the agent-fix pipeline. Pure; the workflow supplies the
// facts (from the event payload and the collaborator permission API) and acts on the answer.

const WRITE_PERMISSIONS = new Set(["admin", "maintain", "write"]);

/**
 * @param {object} e
 * @param {string} e.action "labeled" or "unlabeled"
 * @param {string} e.label the label this event is about
 * @param {string[]} e.issueLabels labels currently on the issue
 * @param {string} e.state issue state
 * @param {boolean} e.isPullRequest the issue is really a pull request
 * @param {string} e.actorPermission permission level of the person who applied the label
 * @param {object} config validated agent-fix config
 * @returns {{allowed: boolean, reason: string, comment: boolean}} comment: tell the issue why
 */
export function evaluateGate(e, config) {
  if (e.label !== config.trigger_label)
    return { allowed: false, reason: "not the trigger label", comment: false };
  if (e.action !== "labeled")
    return { allowed: false, reason: "label removed: run cancelled", comment: false };
  if (!e.issueLabels.includes(config.trigger_label))
    return { allowed: false, reason: "label no longer on the issue", comment: false };
  if (e.isPullRequest)
    return { allowed: false, reason: "pull requests are not handled", comment: false };
  if (e.state !== "open") return { allowed: false, reason: "issue is not open", comment: false };
  if (!WRITE_PERMISSIONS.has(e.actorPermission))
    return {
      allowed: false,
      reason: `the person who applied the label has ${e.actorPermission || "no"} permission; write access is required`,
      comment: true,
    };
  const blocked = config.rejected_labels.filter((l) => e.issueLabels.includes(l));
  if (blocked.length)
    return {
      allowed: false,
      reason: `the issue carries the ${blocked.map((l) => `"${l}"`).join(", ")} label and is never handled automatically`,
      comment: true,
    };
  return { allowed: true, reason: "eligible", comment: false };
}
