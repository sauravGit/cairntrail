import { SECRET_PATTERNS } from "./ledger.mjs";

// Path and size policy for a proposed patch. The built-in floor always applies; the config can
// only add to it. Matching is case-insensitive because the repository is developed on macOS.

/** Cannot be removed by configuration. */
export const FLOOR = [
  ".github/**",
  ".git/**",
  "**/.git/**",
  "SECURITY.md",
  "**/pnpm-lock.yaml",
  "**/package-lock.json",
  "**/npm-shrinkwrap.json",
  "**/yarn.lock",
  "**/bun.lock",
  "**/bun.lockb",
  "**/.npmrc",
  "**/.node-version",
  "release-please-config.json",
  ".release-please-manifest.json",
  "scripts/release*",
  "scripts/agent-fix/**",
  "schemas/agent-fix/**",
];

const cache = new Map();

export function globToRegExp(glob) {
  if (cache.has(glob)) return cache.get(glob);
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        i++;
        if (glob[i + 1] === "/") {
          i++;
          re += "(?:.*/)?";
        } else re += ".*";
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  const r = new RegExp(`^${re}$`, "i");
  cache.set(glob, r);
  return r;
}

export const matchesAny = (path, globs) => globs.some((g) => globToRegExp(g).test(path));

/**
 * @returns {{ok: boolean, violations: {kind: string, path?: string, detail: string}[]}}
 */
export function evaluatePolicy(analysis, config) {
  const violations = [];
  for (const p of analysis.problems) violations.push({ kind: "malformed-patch", detail: p });
  const { max_changed_files: maxFiles, max_changed_lines: maxLines } = config.limits;
  if (analysis.changedFiles > maxFiles)
    violations.push({
      kind: "too-many-files",
      detail: `${analysis.changedFiles} files changed, limit ${maxFiles}`,
    });
  if (analysis.changedLines > maxLines)
    violations.push({
      kind: "too-many-lines",
      detail: `${analysis.changedLines} lines changed, limit ${maxLines}`,
    });
  const protectedGlobs = [...FLOOR, ...config.protected_paths];
  const restricted = config.restricted_areas;
  const allowed = config.allowed_exceptions;
  const seen = new Set();
  for (const f of analysis.files) {
    for (const path of f.paths) {
      if (seen.has(path)) continue;
      seen.add(path);
      if (matchesAny(path, protectedGlobs))
        violations.push({ kind: "protected-path", path, detail: `${path} is protected` });
      else if (matchesAny(path, restricted) && !matchesAny(path, allowed))
        violations.push({
          kind: "restricted-area",
          path,
          detail: `${path} is in a restricted area and not listed in allowed_exceptions`,
        });
    }
  }
  return { ok: violations.length === 0, violations };
}

const GENERIC_SECRET =
  /\b(?:api[_-]?key|secret|token|password)\b["']?\s*[:=]\s*["'][A-Za-z0-9_\-+/=]{20,}["']/i;

/** Secret-looking strings on the lines a patch adds. Returns violations. */
export function findSecrets(patchText) {
  const hits = [];
  let file = "";
  for (const line of patchText.split("\n")) {
    if (line.startsWith("+++ ")) file = line.slice(4).replace(/^b\//, "");
    else if (line.startsWith("+") && !line.startsWith("+++")) {
      const text = line.slice(1);
      if (
        SECRET_PATTERNS.some((re) => new RegExp(re.source, re.flags.replace("g", "")).test(text)) ||
        GENERIC_SECRET.test(text)
      )
        hits.push({
          kind: "secret",
          path: file,
          detail: `a secret-looking value is added in ${file}`,
        });
    }
  }
  return hits;
}
