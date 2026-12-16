import { chmodSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { bundledPaths, type CliSpec } from "./cli.js";

/** Where Cairntrail keeps its own files on macOS; the registry lives here too. */
export function supportDir(home?: string): string {
  // CAIRNTRAIL_HOME relocates all of Cairntrail's own files (tests and the clean-install gate
  // use it), so nothing is written into a real home folder then.
  const override = process.env.CAIRNTRAIL_HOME;
  if (home === undefined && override) return override;
  return join(home ?? homedir(), "Library", "Application Support", "Cairntrail");
}

export function launcherPath(home?: string): string {
  return join(supportDir(home), "bin", "cairntrail");
}

/** Reads a file, or null when it does not exist (no separate existence check to race with). */
function readOrNull(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

function sq(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/** Oldest Node the bundled CLI is tested on (the Node inside VS Code 1.151). */
const MIN_NODE_MAJOR = 24;

/**
 * A stable program for tools outside VS Code (Claude Code). The extension folder changes on every
 * update, so .mcp.json points here instead; the extension rewrites this file on every activation
 * so it always runs the current version. It uses a Node on PATH when that is new enough, else
 * VS Code's own runtime.
 */
export function launcherText(extensionPath: string, execPath: string): string {
  const b = bundledPaths(extensionPath);
  return [
    "#!/bin/sh",
    "# Maintained by the Cairntrail VS Code extension and rewritten when it starts. Do not edit.",
    `CLI=${sq(b.cli)}`,
    `export CAIRNTRAIL_DEJA_BIN=${sq(b.engine)}`,
    `if command -v node >/dev/null 2>&1 && node -e 'process.exit(Number(process.versions.node.split(".")[0])>=${MIN_NODE_MAJOR}?0:1)' >/dev/null 2>&1; then`,
    '  exec node "$CLI" "$@"',
    "fi",
    `ELECTRON_RUN_AS_NODE=1 exec ${sq(execPath)} "$CLI" "$@"`,
    "",
  ].join("\n");
}

/** Writes the launcher when it is missing or out of date. Returns its path. */
export function ensureLauncher(extensionPath: string, execPath: string, home?: string): string {
  const path = launcherPath(home);
  const text = launcherText(extensionPath, execPath);
  const current = readOrNull(path);
  if (current !== text) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  chmodSync(path, 0o755);
  return path;
}

/** The command a tool outside VS Code should run: the stable launcher for the bundled copy. */
export function stableCommand(cli: CliSpec, home?: string): string {
  return cli.source === "bundled" ? launcherPath(home) : cli.command;
}

export interface ClaudePlan {
  root: string;
  mcpPath: string;
  mcpBefore: string | null;
  mcpAfter: string;
  mcpChanges: boolean;
  skillPath: string;
  skillText: string;
  skillExists: boolean;
}

export function mcpEntry(command: string, root: string): Record<string, unknown> {
  return {
    type: "stdio",
    command,
    args: ["mcp", "--consumer", "claude-code", "--project", root],
    env: {},
  };
}

/** Merges the cairntrail server into an existing .mcp.json text; other servers and keys stay. */
export function mergeMcp(existing: string | null, command: string, root: string): string {
  let doc: Record<string, unknown> = {};
  if (existing !== null && existing.trim() !== "") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(existing);
    } catch {
      throw new Error(".mcp.json is not valid JSON; fix it first. Nothing was changed.");
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error(".mcp.json is not a JSON object. Nothing was changed.");
    }
    doc = parsed as Record<string, unknown>;
  }
  const servers = doc.mcpServers;
  if (servers !== undefined && (typeof servers !== "object" || servers === null)) {
    throw new Error(
      '.mcp.json has a "mcpServers" value that is not an object. Nothing was changed.',
    );
  }
  doc.mcpServers = { ...((servers as Record<string, unknown> | undefined) ?? {}) };
  (doc.mcpServers as Record<string, unknown>).cairntrail = mcpEntry(command, root);
  return `${JSON.stringify(doc, null, 2)}\n`;
}

export function skillSource(extensionPath: string): string {
  return join(extensionPath, "bundled", "templates", "cairntrail-refresh", "SKILL.md");
}

export function planClaudeSetup(opts: {
  root: string;
  command: string;
  extensionPath: string;
}): ClaudePlan {
  const mcpPath = join(opts.root, ".mcp.json");
  const mcpBefore = readOrNull(mcpPath);
  const mcpAfter = mergeMcp(mcpBefore, opts.command, opts.root);
  const skillPath = join(opts.root, ".claude", "skills", "cairntrail-refresh", "SKILL.md");
  const skillText = readOrNull(skillSource(opts.extensionPath)) ?? "";
  return {
    root: opts.root,
    mcpPath,
    mcpBefore,
    mcpAfter,
    mcpChanges: mcpBefore !== mcpAfter,
    skillPath,
    skillText,
    skillExists: readOrNull(skillPath) !== null,
  };
}

/**
 * Writes the plan. A file that already exists is copied to the backup folder first. A skill file
 * that already exists is left alone (it may be edited). Returns what changed.
 */
export function applyClaudeSetup(
  plan: ClaudePlan,
  backupDir: string,
  now: Date = new Date(),
): { wrote: string[]; backedUp: string[] } {
  const wrote: string[] = [];
  const backedUp: string[] = [];
  if (plan.mcpChanges) {
    if (plan.mcpBefore !== null) {
      mkdirSync(backupDir, { recursive: true });
      const stamp = now.toISOString().replace(/[:.]/g, "-");
      const dest = join(backupDir, `${stamp}-mcp.json`);
      copyFileSync(plan.mcpPath, dest);
      backedUp.push(dest);
    }
    writeFileSync(plan.mcpPath, plan.mcpAfter);
    wrote.push(plan.mcpPath);
  }
  if (!plan.skillExists && plan.skillText) {
    mkdirSync(dirname(plan.skillPath), { recursive: true });
    writeFileSync(plan.skillPath, plan.skillText);
    wrote.push(plan.skillPath);
  }
  return { wrote, backedUp };
}
