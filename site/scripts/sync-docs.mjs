// Copies the canonical Markdown in ../docs into Starlight's content collection.
// docs/ stays readable on GitHub; the site renders the same files.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "..", "..", "docs");
const dest = join(here, "..", "src", "content", "docs", "docs");
rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
cpSync(src, dest, {
  recursive: true,
  filter: (p) => !p.includes(`${join("design", "handoff")}`) && !p.endsWith(".json"),
});

// Versions page: one link per release tag, built by build-versions.mjs.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

let tags = [];
try {
  tags = execFileSync("git", ["tag", "--list", "v*", "--sort=-v:refname"], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
} catch {
  tags = [];
}
writeFileSync(
  join(dest, "versions.md"),
  `---\ntitle: Versions\ndescription: Documentation for each release.\n---\n\n` +
    `You are reading the docs for the latest version.\n\n` +
    (tags.length
      ? tags.map((t) => `- [${t}](/cairntrail/${t}/docs/quick-start/)`).join("\n")
      : "No release has been published yet. Each release's docs will be listed here.") +
    "\n",
);
console.log(`synced ${src} -> ${dest}`);
