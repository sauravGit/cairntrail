import { chmodSync, existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** How to run the Cairntrail CLI: a program, leading arguments, and the environment it needs. */
export interface CliSpec {
  command: string;
  args: string[];
  env: Record<string, string>;
  /** Where it came from, for messages: the user's setting, the copy in this extension, or install.sh. */
  source: "setting" | "bundled" | "installed";
}

export interface ResolveOptions {
  setting?: string | undefined;
  /** Directory of this extension (context.extensionPath). */
  extensionPath?: string | undefined;
  /** The extension host's own runtime. It runs the bundled CLI as plain Node via ELECTRON_RUN_AS_NODE. */
  execPath?: string;
  home?: string;
}

export function bundledPaths(extensionPath: string): { cli: string; engine: string } {
  return {
    cli: join(extensionPath, "bundled", "cli", "cairntrail.mjs"),
    engine: join(extensionPath, "bundled", "vendor", "deja"),
  };
}

/**
 * Which CLI to run, as absolute paths only (never a shell lookup): the user's setting, then the
 * copy bundled in this extension (always the same version as the extension), then the one
 * install.sh placed. The bundled copy runs on the extension host's own Node, so a person who only
 * installed the extension needs no separate Node or installer.
 */
export function resolveCli(opts: ResolveOptions): CliSpec | null {
  if (opts.setting) {
    return existsSync(opts.setting)
      ? { command: opts.setting, args: [], env: {}, source: "setting" }
      : null;
  }
  if (opts.extensionPath) {
    const b = bundledPaths(opts.extensionPath);
    if (existsSync(b.cli) && existsSync(b.engine)) {
      return {
        command: opts.execPath ?? process.execPath,
        args: [b.cli],
        env: { ELECTRON_RUN_AS_NODE: "1", CAIRNTRAIL_DEJA_BIN: b.engine },
        source: "bundled",
      };
    }
  }
  const installed = join(opts.home ?? homedir(), ".local", "bin", "cairntrail");
  return existsSync(installed)
    ? { command: installed, args: [], env: {}, source: "installed" }
    : null;
}

/**
 * The VSIX format does not keep the execute bit, so the bundled engine arrives non-executable.
 * Restore it. Returns false when there is no bundled engine to prepare.
 */
export function prepareBundled(extensionPath: string): boolean {
  const { engine } = bundledPaths(extensionPath);
  if (!existsSync(engine)) return false;
  if ((statSync(engine).mode & 0o111) !== 0o111) chmodSync(engine, 0o755);
  return true;
}
