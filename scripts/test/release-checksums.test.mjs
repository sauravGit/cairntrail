import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../..", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "cairntrail-checksums-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const ARM = "a".repeat(64);
const AMD = "b".repeat(64);
const manifest = (prefix) =>
  [
    `${ARM}  ${prefix}cairntrail-0.3.0-darwin-arm64.tar.gz`,
    `${AMD}  ${prefix}cairntrail-0.3.0-darwin-amd64.tar.gz`,
    `${"c".repeat(64)}  ${prefix}install.sh`,
  ].join("\n");

// The awk program install.sh runs, taken from the script itself so the test cannot drift.
const installerAwk = () => {
  const line = readFileSync(join(root, "installer/install.sh"), "utf8")
    .split("\n")
    .find((l) => l.startsWith('want="$(awk '));
  return /awk -v f="\$TARBALL" '([^']+)'/.exec(line)[1];
};

describe("release checksum manifest", () => {
  for (const [label, prefix] of [
    ["bare names", ""],
    ["./ prefixed names", "./"],
    ["binary-marker names", "*"],
  ]) {
    it(`homebrew formula resolves both architectures from ${label}`, () => {
      const file = join(dir, `m-${label.replace(/\W+/g, "-")}.txt`);
      writeFileSync(file, `${manifest(prefix)}\n`);
      const out = execFileSync("node", ["scripts/homebrew-formula.mjs", "0.3.0", file], {
        cwd: root,
        encoding: "utf8",
      });
      expect(out).toContain(`sha256 "${ARM}"`);
      expect(out).toContain(`sha256 "${AMD}"`);
    });

    it(`install.sh lookup resolves each tarball from ${label}`, () => {
      const file = join(dir, `i-${label.replace(/\W+/g, "-")}.txt`);
      writeFileSync(file, `${manifest(prefix)}\n`);
      const find = (name) =>
        execFileSync("awk", ["-v", `f=${name}`, installerAwk(), file], { encoding: "utf8" }).trim();
      expect(find("cairntrail-0.3.0-darwin-arm64.tar.gz")).toBe(ARM);
      expect(find("cairntrail-0.3.0-darwin-amd64.tar.gz")).toBe(AMD);
      expect(find("cairntrail-0.3.0-darwin-arm64.tar.gz.evil")).toBe("");
    });
  }

  it("the release workflow writes bare names", () => {
    const wf = readFileSync(join(root, ".github/workflows/release.yml"), "utf8");
    expect(wf).not.toMatch(/shasum -a 256 [^\n]*\.\/\*/);
  });
});
