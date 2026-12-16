#!/usr/bin/env node
// Builds the per-architecture macOS release tarballs and checksums into release/.
// Usage: node scripts/package-release.mjs [--arch arm64|amd64|all]
// Each tarball holds: bin/cairntrail launcher, lib/ (bundled CLI + monitor assets),
// vendor/deja (verified engine for that arch), the .vsix for that arch (which itself bundles the CLI
// and engine), templates, installer, notices.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  cpSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const version = JSON.parse(readFileSync(join(root, "packages/cli/package.json"), "utf8")).version;
const archArg = process.argv.includes("--arch")
  ? process.argv[process.argv.indexOf("--arch") + 1]
  : "all";
const arches = archArg === "all" ? ["arm64", "amd64"] : [archArg];
const out = join(root, "release");
mkdirSync(out, { recursive: true });

// One extension package per architecture: it carries the CLI and that architecture's engine, so
// installing it from a marketplace needs no separate installer or Node.
const vsceTarget = { arm64: "darwin-arm64", amd64: "darwin-x64" };
function buildVsix(arch) {
  const bundled = join(root, "packages/vscode/bundled");
  rmSync(bundled, { recursive: true, force: true });
  mkdirSync(join(bundled, "vendor"), { recursive: true });
  cpSync(join(root, "packages/cli/dist"), join(bundled, "cli"), {
    recursive: true,
    filter: (src) => !src.endsWith(".map") && !src.endsWith("meta.json"),
  });
  const engine = join(root, `.vendor/deja-0.25.4-darwin-${arch}`);
  copyFileSync(join(engine, "deja"), join(bundled, "vendor/deja"));
  copyFileSync(join(engine, "LICENSE"), join(bundled, "vendor/DEJA-VU-LICENSE"));
  chmodSync(join(bundled, "vendor/deja"), 0o755);
  // The refresh skill that "Set up Claude Code" writes into a project.
  cpSync(join(root, "installer/templates/claude-skill"), join(bundled, "templates"), {
    recursive: true,
  });
  const out = join(
    root,
    "packages/vscode",
    `cairntrail-vscode-${version}-${vsceTarget[arch]}.vsix`,
  );
  rmSync(out, { force: true });
  execFileSync(
    "pnpm",
    [
      "-C",
      "packages/vscode",
      "exec",
      "vsce",
      "package",
      "--no-dependencies",
      "--target",
      vsceTarget[arch],
      "-o",
      out,
    ],
    { stdio: "inherit" },
  );
  rmSync(bundled, { recursive: true, force: true });
  return out;
}

const sums = [];
for (const arch of arches) {
  execFileSync(process.execPath, [join(root, "scripts/fetch-deja.mjs"), arch], {
    stdio: "inherit",
  });
  const name = `cairntrail-${version}-darwin-${arch}`;
  const stage = join(out, name);
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(join(stage, "bin"), { recursive: true });
  mkdirSync(join(stage, "lib"), { recursive: true });
  mkdirSync(join(stage, "vendor"), { recursive: true });
  cpSync(join(root, "packages/cli/dist"), join(stage, "lib"), {
    recursive: true,
    filter: (src) => !src.endsWith(".map") && !src.endsWith("meta.json"),
  });
  copyFileSync(join(root, `.vendor/deja-0.25.4-darwin-${arch}/deja`), join(stage, "vendor/deja"));
  copyFileSync(
    join(root, `.vendor/deja-0.25.4-darwin-${arch}/LICENSE`),
    join(stage, "vendor/DEJA-VU-LICENSE"),
  );
  chmodSync(join(stage, "vendor/deja"), 0o755);
  const vsix = buildVsix(arch);
  copyFileSync(vsix, join(stage, `cairntrail-vscode-${version}-${vsceTarget[arch]}.vsix`));
  cpSync(join(root, "installer/templates"), join(stage, "templates"), { recursive: true });
  for (const f of ["install.sh", "uninstall.sh"]) {
    copyFileSync(join(root, "installer", f), join(stage, f));
    chmodSync(join(stage, f), 0o755);
  }
  for (const f of ["LICENSE", "THIRD_PARTY_NOTICES.md", "README.md"])
    copyFileSync(join(root, f), join(stage, f));
  // The launcher runs the bundled CLI with the user's Node and the bundled engine.
  writeFileSync(
    join(stage, "bin/cairntrail"),
    `#!/bin/sh
# Cairntrail launcher (installed by install.sh). Requires Node.js >= 26.
self="$0"
while [ -L "$self" ]; do
  link="$(readlink "$self")"
  case "$link" in /*) self="$link" ;; *) self="$(dirname "$self")/$link" ;; esac
done
here="$(cd "$(dirname "$self")/.." && pwd -P)"
CAIRNTRAIL_DEJA_BIN="\${CAIRNTRAIL_DEJA_BIN:-$here/vendor/deja}" exec node "$here/lib/cairntrail.mjs" "$@"
`,
  );
  chmodSync(join(stage, "bin/cairntrail"), 0o755);
  writeFileSync(join(stage, "VERSION"), `${version}\n${arch}\n`);
  const tarball = `${name}.tar.gz`;
  // Deterministic-ish archive: sorted entries, fixed owner.
  execFileSync("tar", ["--uid", "0", "--gid", "0", "-czf", join(out, tarball), "-C", out, name]);
  rmSync(stage, { recursive: true, force: true });
  const sha = createHash("sha256")
    .update(readFileSync(join(out, tarball)))
    .digest("hex");
  sums.push(`${sha}  ${tarball}`);
  console.log(`${tarball} ${sha}`);
}
copyFileSync(join(root, "installer/install.sh"), join(out, "install.sh"));
copyFileSync(join(root, "installer/uninstall.sh"), join(out, "uninstall.sh"));
for (const f of ["install.sh", "uninstall.sh"]) {
  sums.push(
    `${createHash("sha256")
      .update(readFileSync(join(out, f)))
      .digest("hex")}  ${f}`,
  );
}
writeFileSync(join(out, "checksums.txt"), `${sums.join("\n")}\n`);
console.log(`wrote ${join(out, "checksums.txt")}`);
