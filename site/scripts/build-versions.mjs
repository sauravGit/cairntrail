// Versioned docs: builds the docs of every release tag (vX.Y.Z) from that tag's own sources and
// places them under site/dist/<tag>/, next to the latest docs at the site root.
// Tags without a site/ directory are skipped. Run after `pnpm -C site build`.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../..", import.meta.url));
const git = (...a) => execFileSync("git", a, { cwd: repo, encoding: "utf8" }).trim();
const tags = git("tag", "--list", "v*", "--sort=-v:refname").split("\n").filter(Boolean);
for (const tag of tags) {
  const wt = mkdtempSync(join(tmpdir(), `ct-docs-${tag}-`));
  try {
    git("worktree", "add", "--detach", wt, tag);
    if (!existsSync(join(wt, "site", "astro.config.mjs"))) {
      console.log(`skip ${tag}: no site/`);
      continue;
    }
    const env = {
      ...process.env,
      CAIRNTRAIL_DOCS_BASE: `/cairntrail/${tag}`,
      ASTRO_TELEMETRY_DISABLED: "1",
    };
    execFileSync("pnpm", ["install", "--frozen-lockfile"], { cwd: wt, env, stdio: "inherit" });
    execFileSync("pnpm", ["-C", "site", "build"], { cwd: wt, env, stdio: "inherit" });
    cpSync(join(wt, "site", "dist"), join(repo, "site", "dist", tag), { recursive: true });
    console.log(`built docs for ${tag}`);
  } finally {
    git("worktree", "remove", "--force", wt);
    rmSync(wt, { recursive: true, force: true });
  }
}
if (!tags.length) console.log("no release tags yet: only the latest docs are built");
