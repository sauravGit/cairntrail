import { loadConfig } from "../config.mjs";

export const config = loadConfig();
export const HEAD = "a".repeat(40);

/** Builds a minimal `git diff` for the given files: [{path, added, removed}] */
export function makePatch(files) {
  return files
    .map(({ path, old = path, added = 1, removed = 0, extra = [] }) => {
      const body = [
        ...Array.from({ length: removed }, (_, i) => `-old ${i}`),
        ...Array.from({ length: added }, (_, i) => `+new ${i}`),
      ];
      return [
        `diff --git a/${old} b/${path}`,
        ...extra,
        "index 1111111..2222222 100644",
        `--- a/${old}`,
        `+++ b/${path}`,
        `@@ -1,${removed} +1,${added} @@`,
        ...body,
        "",
      ].join("\n");
    })
    .join("");
}

export function review(over = {}) {
  return JSON.stringify({ head_sha: HEAD, round: 1, verdict: "approve", findings: [], ...over });
}

export const finding = (over = {}) => ({
  id: "F1",
  severity: "blocker",
  path: "packages/core/src/x.ts",
  claim: "claim",
  evidence: "evidence",
  status: "open",
  ...over,
});
