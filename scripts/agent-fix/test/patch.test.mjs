import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { analyzePatch } from "../patch.mjs";
import { evaluatePolicy, globToRegExp, matchesAny } from "../policy.mjs";
import { config, makePatch } from "./helpers.mjs";

const fixture = (n) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");

describe("patch analysis", () => {
  it("counts files and changed lines of a clean fix", () => {
    const a = analyzePatch(fixture("clean.patch"));
    expect(a.problems).toEqual([]);
    expect(a.changedFiles).toBe(2);
    expect(a.changedLines).toBe(4);
    expect(evaluatePolicy(a, config).ok).toBe(true);
  });

  it("does not count hunk content that looks like headers", () => {
    const text = [
      "diff --git a/docs/a.md b/docs/a.md",
      "--- a/docs/a.md",
      "+++ b/docs/a.md",
      "@@ -1,1 +1,1 @@",
      "--- not a header",
      "+++ also not a header",
      "",
    ].join("\n");
    const a = analyzePatch(text);
    expect(a.problems).toEqual([]);
    expect(a.changedLines).toBe(2);
  });

  it("rejects empty, truncated and unrecognized input", () => {
    expect(analyzePatch("").problems).toContain("empty patch");
    expect(analyzePatch("hello\n").problems[0]).toMatch(/before the first file header/);
    expect(analyzePatch("diff --git a/x b/x\nwhat is this\n").problems.join()).toMatch(
      /unrecognized/,
    );
    expect(
      analyzePatch("diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,3 +1,3 @@\n+a\n").problems,
    ).toContain("truncated hunk");
  });

  it("flags binary changes, symlinks, submodules, traversal and quoted paths", () => {
    const bin = "diff --git a/x.png b/x.png\nGIT binary patch\nliteral 3\nAAAA\n";
    expect(analyzePatch(bin).problems.join()).toMatch(/binary change/);
    const link =
      "diff --git a/l b/l\nnew file mode 120000\nindex 1..2\n--- /dev/null\n+++ b/l\n@@ -0,0 +1,1 @@\n+target\n";
    expect(analyzePatch(link).problems.join()).toMatch(/symlink/);
    const sub = "diff --git a/m b/m\nnew file mode 160000\n";
    expect(analyzePatch(sub).problems.join()).toMatch(/submodule/);
    expect(analyzePatch(makePatch([{ path: "../escape.txt" }])).problems.join()).toMatch(
      /unsafe path/,
    );
    expect(analyzePatch(makePatch([{ path: "a/.git/config" }])).problems.join()).toMatch(
      /inside .git/,
    );
    expect(analyzePatch('diff --git "a/q" "b/q"\n').problems.join()).toMatch(/unparseable|quoted/);
  });

  it("includes rename sources, so moving a protected file is caught", () => {
    const rename = [
      "diff --git a/.github/CODEOWNERS b/docs/owners.md",
      "similarity index 100%",
      "rename from .github/CODEOWNERS",
      "rename to docs/owners.md",
      "",
    ].join("\n");
    const a = analyzePatch(rename);
    expect(a.files[0].paths).toContain(".github/CODEOWNERS");
    const r = evaluatePolicy(a, config);
    expect(r.ok).toBe(false);
    expect(r.violations.some((v) => v.kind === "protected-path")).toBe(true);
  });
});

describe("path and size policy", () => {
  it("rejects a patch that edits .github/", () => {
    const r = evaluatePolicy(analyzePatch(fixture("workflow.patch")), config);
    expect(r.ok).toBe(false);
    expect(r.violations[0]).toMatchObject({
      kind: "protected-path",
      path: ".github/workflows/ci.yml",
    });
  });

  it("matches case-insensitively, so .GitHub/ cannot slip past on macOS", () => {
    const r = evaluatePolicy(
      analyzePatch(makePatch([{ path: ".GitHub/workflows/x.yml" }])),
      config,
    );
    expect(r.ok).toBe(false);
  });

  it("enforces lockfiles, release config and SECURITY.md even if the config forgot them", () => {
    const bare = { ...config, protected_paths: [], restricted_areas: [], allowed_exceptions: [] };
    for (const path of [
      "pnpm-lock.yaml",
      "packages/cli/package-lock.json",
      "SECURITY.md",
      "release-please-config.json",
      ".release-please-manifest.json",
      "scripts/release-notes.mjs",
      "scripts/agent-fix/policy.mjs",
      ".github/agent-fix.yml",
    ]) {
      expect(evaluatePolicy(analyzePatch(makePatch([{ path }])), bare).ok, path).toBe(false);
    }
  });

  it("denies unlisted files in restricted areas and honours allowed_exceptions", () => {
    const patch = analyzePatch(makePatch([{ path: "scripts/helper.mjs" }]));
    const denied = evaluatePolicy(patch, config);
    expect(denied.violations[0].kind).toBe("restricted-area");
    const allowed = evaluatePolicy(patch, {
      ...config,
      allowed_exceptions: ["scripts/helper.mjs"],
    });
    expect(allowed.ok).toBe(true);
  });

  it("enforces file and line caps from the patch text", () => {
    const eight = Array.from({ length: 8 }, (_, i) => ({ path: `docs/f${i}.md` }));
    expect(
      evaluatePolicy(analyzePatch(makePatch(eight)), config).violations.map((v) => v.kind),
    ).toContain("too-many-files");
    const seven = Array.from({ length: 7 }, (_, i) => ({
      path: `docs/f${i}.md`,
      added: 25,
      removed: 25,
    }));
    const big = evaluatePolicy(analyzePatch(makePatch(seven)), config);
    expect(big.violations.map((v) => v.kind)).toEqual(["too-many-lines"]);
    const edge = evaluatePolicy(
      analyzePatch(makePatch([{ path: "docs/a.md", added: 150, removed: 150 }])),
      config,
    );
    expect(edge.ok).toBe(true);
    const over = evaluatePolicy(
      analyzePatch(makePatch([{ path: "docs/a.md", added: 151, removed: 150 }])),
      config,
    );
    expect(over.ok).toBe(false);
  });

  it("globs: ** crosses directories, * does not", () => {
    expect(globToRegExp("a/**").test("a/b/c.txt")).toBe(true);
    expect(globToRegExp("a/*").test("a/b/c.txt")).toBe(false);
    expect(globToRegExp("**/x.lock").test("x.lock")).toBe(true);
    expect(globToRegExp("**/x.lock").test("p/q/x.lock")).toBe(true);
    expect(globToRegExp("a.b").test("aXb")).toBe(false);
    expect(matchesAny("docs/a.md", ["src/**"])).toBe(false);
  });
});
