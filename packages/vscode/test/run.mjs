// Extension integration tests against the minimum and latest supported VS Code.
// Versions: CAIRNTRAIL_VSCODE_VERSIONS (comma list), default "1.101.0,stable".
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runTests } from "@vscode/test-electron";

const here = dirname(fileURLToPath(import.meta.url));
const ext = resolve(here, "..");
const cliJs = resolve(ext, "..", "cli", "dist", "cairntrail.mjs");
const versions = (process.env.CAIRNTRAIL_VSCODE_VERSIONS ?? "1.101.0,stable").split(",");

// Short base path: VS Code puts IPC sockets in the user-data dir and macOS caps socket paths at 104 bytes.
const base = realpathSync.native(
  mkdtempSync(join(process.platform === "darwin" ? "/tmp" : tmpdir(), "ctv-")),
);
const env = {
  CAIRNTRAIL_HOME: join(base, "data"),
  CAIRNTRAIL_CLAUDE_ROOT: join(base, "claude"),
  CAIRNTRAIL_VSCODE_USER_DIRS: join(base, "vscode-user"),
};
const project = join(base, "work", "demo-app");
const other = join(base, "work", "other-app");
for (const d of [project, other, env.CAIRNTRAIL_CLAUDE_ROOT, env.CAIRNTRAIL_VSCODE_USER_DIRS])
  mkdirSync(d, { recursive: true });
const wrapper = join(base, "bin", "cairntrail");
mkdirSync(dirname(wrapper), { recursive: true });
writeFileSync(wrapper, `#!/bin/sh\nexec "${process.execPath}" "${cliJs}" "$@"\n`);
chmodSync(wrapper, 0o755);
execFileSync(wrapper, ["project", "add", project], {
  env: { ...process.env, ...env },
  stdio: "inherit",
});

let failed = 0;
let n = 0;
for (const version of versions) {
  for (const [scenario, folder] of [
    ["registered", project],
    ["unregistered", other],
  ]) {
    const userData = join(base, `u${n++}`);
    mkdirSync(join(userData, "User"), { recursive: true });
    writeFileSync(
      join(userData, "User", "settings.json"),
      JSON.stringify({ "cairntrail.cliPath": wrapper }),
    );
    try {
      await runTests({
        version,
        extensionDevelopmentPath: ext,
        extensionTestsPath: join(here, "suite", "index.cjs"),
        launchArgs: [
          folder,
          "--disable-extensions",
          "--disable-workspace-trust",
          "--user-data-dir",
          userData,
          "--skip-welcome",
          "--skip-release-notes",
        ],
        extensionTestsEnv: { ...env, CT_EXPECT: scenario, CT_PROJECT_ROOT: project },
      });
    } catch (e) {
      failed++;
      console.error(`FAILED vscode ${version} ${scenario}: ${e}`);
    }
  }
}
process.exit(failed ? 1 : 0);
