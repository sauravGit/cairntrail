// Release gate: installs the built VSIX into a fresh VS Code (empty user-data and extensions
// dirs, a PATH with no node and no Cairntrail install) and checks that the extension runs its
// bundled CLI and engine and that its MCP server answers. Nothing here reads real transcripts.
// Usage: node test/clean-install.mjs <path-to.vsix> [versionList]   (default "1.101.0,stable")
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  statSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  downloadAndUnzipVSCode,
  resolveCliArgsFromVSCodeExecutablePath,
  runTests,
} from "@vscode/test-electron";

const here = dirname(fileURLToPath(import.meta.url));
const vsix = resolve(process.argv[2] ?? "");
if (!existsSync(vsix)) {
  console.error("usage: node test/clean-install.mjs <path-to.vsix> [versionList]");
  process.exit(2);
}
const versions = (
  process.argv[3] ??
  process.env.CAIRNTRAIL_VSCODE_VERSIONS ??
  "1.101.0,stable"
).split(",");

let failed = 0;
let n = 0;
for (const version of versions) {
  // Short base path: VS Code puts IPC sockets in the user-data dir and macOS caps them at 104 bytes.
  const base = realpathSync.native(mkdtempSync(join("/tmp", `ctci${n++}-`)));
  const dirs = {
    userData: join(base, "u"),
    extensions: join(base, "x"),
    data: join(base, "data"),
    claude: join(base, "claude"),
    vscodeUser: join(base, "vsu"),
    project: join(base, "work", "demo-app"),
  };
  for (const d of Object.values(dirs)) mkdirSync(d, { recursive: true });
  const env = {
    // No node, no ~/.local/bin/cairntrail: the extension must bring everything itself.
    PATH: "/usr/bin:/bin",
    // Never override HOME: macOS then finds no login keychain for VS Code and shows a keychain
    // dialog that nobody can answer on a runner. Cairntrail's own variables isolate its data.
    CAIRNTRAIL_HOME: dirs.data,
    CAIRNTRAIL_CLAUDE_ROOT: dirs.claude,
    CAIRNTRAIL_VSCODE_USER_DIRS: dirs.vscodeUser,
  };
  try {
    const exe = await downloadAndUnzipVSCode(version);
    const [cli, ...cliArgs] = resolveCliArgsFromVSCodeExecutablePath(exe);
    execFileSync(
      cli,
      [
        ...cliArgs,
        "--install-extension",
        vsix,
        "--extensions-dir",
        dirs.extensions,
        "--user-data-dir",
        dirs.userData,
      ],
      { stdio: "inherit", env: { ...process.env, ...env } },
    );
    const installed = readdirSync(dirs.extensions).find((d) =>
      d.startsWith("cairntrail.cairntrail-vscode-"),
    );
    if (!installed) throw new Error("the VSIX did not install");
    const extPath = join(dirs.extensions, installed);
    const bundledCli = join(extPath, "bundled", "cli", "cairntrail.mjs");
    const engine = join(extPath, "bundled", "vendor", "deja");
    for (const f of [bundledCli, engine, join(extPath, "bundled", "cli", "static", "index.html")])
      if (!existsSync(f)) throw new Error(`missing from the installed extension: ${f}`);
    // The extension restores the engine's execute bit on activation, so do not require it here.
    if (statSync(engine).size < 1_000_000) throw new Error("bundled engine is suspiciously small");
    chmodSync(engine, 0o755); // setup only: registering the project below runs the CLI before activation
    execFileSync(exe, [bundledCli, "project", "add", dirs.project], {
      env: { ...env, ELECTRON_RUN_AS_NODE: "1", CAIRNTRAIL_DEJA_BIN: engine },
      stdio: "inherit",
    });
    await runTests({
      vscodeExecutablePath: exe,
      extensionDevelopmentPath: extPath,
      extensionTestsPath: join(here, "suite", "index.cjs"),
      launchArgs: [
        dirs.project,
        "--disable-workspace-trust",
        "--user-data-dir",
        dirs.userData,
        "--extensions-dir",
        join(base, "empty-ext"),
        "--skip-welcome",
        "--skip-release-notes",
      ],
      extensionTestsEnv: { ...env, CT_EXPECT: "bundled", CT_PROJECT_ROOT: dirs.project },
    });
    console.log(`clean install ok on VS Code ${version}`);
  } catch (e) {
    failed++;
    console.error(`FAILED clean install on VS Code ${version}: ${e}`);
  }
}
process.exit(failed ? 1 : 0);
