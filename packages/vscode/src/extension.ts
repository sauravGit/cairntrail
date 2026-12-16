import { type ChildProcess, execFile, spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import * as vscode from "vscode";
import { type CliSpec, prepareBundled, resolveCli } from "./cli.js";
import {
  applyClaudeSetup,
  type ClaudePlan,
  ensureLauncher,
  planClaudeSetup,
  stableCommand,
  supportDir,
} from "./setup.js";

interface ProjectRecord {
  id: string;
  name: string;
  root: string;
}

interface Coverage {
  label: string;
  discovered: number;
  admitted: number;
  rejected: number;
  quarantined: number;
  warnings: number;
}

interface Status {
  project: ProjectRecord;
  admission: { coverage: Coverage[]; indexedAt: string | null } | null;
  freshness: {
    indexedAt: string | null;
    stale: boolean;
    changedSinceIndex: number;
    newSinceIndex?: number;
  };
  ledgerHead: number;
  ledgerChainBrokenAt: number | null;
  ledgerUnreadableLine?: number | null;
  consumers: Record<string, { consumer: string; acquiredRev: number; acquiredAt: string }>;
}

export const REFRESH_PROMPT =
  "Use the cairntrail_refresh tool to load this project's continuity context, then continue from the handoff it returns.";

function run(
  cli: CliSpec,
  args: string[],
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(
      cli.command,
      [...cli.args, ...args],
      {
        timeout: 120_000,
        maxBuffer: 16 * 1024 * 1024,
        env: { ...process.env, ...cli.env },
      },
      (err, stdout, stderr) => {
        const code =
          err && typeof (err as NodeJS.ErrnoException).code === "number"
            ? Number((err as NodeJS.ErrnoException).code)
            : err
              ? 1
              : 0;
        resolve({ code, stdout: String(stdout), stderr: String(stderr) });
      },
    );
  });
}

class StatusTree implements vscode.TreeDataProvider<vscode.TreeItem> {
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.emitter.event;
  items: vscode.TreeItem[] = [new vscode.TreeItem("Loading…")];
  set(items: vscode.TreeItem[]): void {
    this.items = items;
    this.emitter.fire();
  }
  getTreeItem(e: vscode.TreeItem): vscode.TreeItem {
    return e;
  }
  getChildren(e?: vscode.TreeItem): vscode.TreeItem[] {
    if (!e) return this.items;
    return ((e as vscode.TreeItem & { children?: vscode.TreeItem[] }).children ??
      []) as vscode.TreeItem[];
  }
}

function leaf(label: string, description?: string, tooltip?: string): vscode.TreeItem {
  const t = new vscode.TreeItem(label);
  if (description !== undefined) t.description = description;
  if (tooltip !== undefined) t.tooltip = tooltip;
  return t;
}

function group(label: string, children: vscode.TreeItem[]): vscode.TreeItem {
  const t = new vscode.TreeItem(
    label,
    vscode.TreeItemCollapsibleState.Expanded,
  ) as vscode.TreeItem & {
    children: vscode.TreeItem[];
  };
  t.children = children;
  return t;
}

type State = "starting" | "ready" | "unregistered" | "untrusted" | "multi" | "nocli";

const NEVER_KEY = "cairntrail.neverSetUp";

export interface CairntrailApi {
  detect(): Promise<void>;
  project(): ProjectRecord | null;
  reason(): string;
  definitions(): vscode.McpStdioServerDefinition[];
  statusText(): string;
}

export function activate(context: vscode.ExtensionContext): CairntrailApi {
  const changed = new vscode.EventEmitter<void>();
  const tree = new StatusTree();
  const bar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  bar.command = "cairntrail.menu";
  bar.name = "Cairntrail";
  let project: ProjectRecord | null = null;
  let reason = "starting";
  let state: State = "starting";
  let monitor: ChildProcess | null = null;
  let offered = false;

  prepareBundled(context.extensionPath);
  const cli = () =>
    resolveCli({
      setting: vscode.workspace.getConfiguration("cairntrail").get<string>("cliPath") || undefined,
      extensionPath: context.extensionPath,
      execPath: process.execPath,
    });

  const neverList = (): string[] => context.globalState.get<string[]>(NEVER_KEY) ?? [];

  async function offerSetup(root: string): Promise<void> {
    if (neverList().includes(root)) return;
    const pick = await vscode.window.showInformationMessage(
      `Set up Cairntrail for ${basename(root)}? It registers this folder only, so Copilot Chat can pick up work from Claude Code. Nothing is written until you click.`,
      "Set up",
      "Not now",
      "Never for this folder",
    );
    if (pick === "Set up") await vscode.commands.executeCommand("cairntrail.setupProject");
    else if (pick === "Never for this folder") {
      await context.globalState.update(NEVER_KEY, [...neverList(), root]);
    }
  }

  async function setupProject(): Promise<void> {
    const bin = cli();
    const root = workspaceRoot();
    if (!bin || !root || !vscode.workspace.isTrusted) {
      void vscode.window.showWarningMessage(`Cairntrail: ${reason}`);
      return;
    }
    await context.globalState.update(
      NEVER_KEY,
      neverList().filter((r) => r !== root),
    );
    const r = await run(bin, ["project", "add", root]);
    if (r.code !== 0) {
      void vscode.window.showErrorMessage(
        `Cairntrail could not set up this folder: ${(r.stderr || r.stdout).trim().split("\n")[0] ?? "unknown error"}`,
      );
      return;
    }
    await detect();
    const pick = await vscode.window.showInformationMessage(
      `Cairntrail is on for ${basename(root)}. Copilot Chat has the Cairntrail tools now. Use Claude Code in this folder too?`,
      "Set up Claude Code",
      "Not now",
    );
    if (pick === "Set up Claude Code")
      await vscode.commands.executeCommand("cairntrail.setupClaudeCode");
  }

  async function showDiff(plan: ClaudePlan): Promise<void> {
    const dir = mkdtempSync(join(tmpdir(), "cairntrail-diff-"));
    const before = join(dir, "before.mcp.json");
    const after = join(dir, "after.mcp.json");
    writeFileSync(before, plan.mcpBefore ?? "");
    writeFileSync(after, plan.mcpAfter);
    await vscode.commands.executeCommand(
      "vscode.diff",
      vscode.Uri.file(before),
      vscode.Uri.file(after),
      `Cairntrail: changes to ${plan.mcpPath}`,
    );
  }

  async function setupClaudeCode(): Promise<void> {
    const bin = cli();
    if (!project || !bin) {
      void vscode.window.showWarningMessage(`Cairntrail: ${reason}`);
      return;
    }
    let plan: ClaudePlan;
    try {
      const command = stableCommand(bin);
      if (bin.source === "bundled") ensureLauncher(context.extensionPath, process.execPath);
      plan = planClaudeSetup({ root: project.root, command, extensionPath: context.extensionPath });
    } catch (e) {
      void vscode.window.showErrorMessage(`Cairntrail: ${(e as Error).message}`);
      return;
    }
    const what = [
      plan.mcpChanges
        ? `${plan.mcpBefore === null ? "create" : "change"} .mcp.json (other servers are kept${plan.mcpBefore === null ? "" : "; a backup is saved"})`
        : ".mcp.json is already set up",
      plan.skillExists ? "keep your existing refresh skill" : "add the refresh skill",
    ].join("; ");
    for (;;) {
      const pick = await vscode.window.showInformationMessage(
        `Set up Claude Code for ${basename(plan.root)}: ${what}.`,
        { modal: true },
        "Set up",
        "Show changes",
      );
      if (pick === "Show changes") {
        await showDiff(plan);
        continue;
      }
      if (pick !== "Set up") return;
      break;
    }
    try {
      const done = applyClaudeSetup(plan, join(supportDir(), "backups"));
      void vscode.window.showInformationMessage(
        done.wrote.length
          ? "Claude Code is set up. Restart Claude Code in this folder and approve the cairntrail server when it asks."
          : "Claude Code was already set up for this folder.",
      );
    } catch (e) {
      void vscode.window.showErrorMessage(`Cairntrail: ${(e as Error).message}`);
    }
  }

  async function menu(): Promise<void> {
    type Item = vscode.QuickPickItem & { command: string };
    const items: Item[] = [];
    if (project) {
      items.push(
        {
          label: "$(graph) Open monitor",
          description: "inside VS Code",
          command: "cairntrail.openMonitor",
        },
        {
          label: "$(refresh) Refresh context",
          description: "read new transcripts and open Copilot Chat",
          command: "cairntrail.refresh",
        },
        { label: "$(copy) Copy refresh prompt", command: "cairntrail.copyRefreshPrompt" },
        {
          label: "$(terminal) Set up Claude Code for this project",
          command: "cairntrail.setupClaudeCode",
        },
      );
    } else if (state === "unregistered") {
      items.push({
        label: "$(add) Set up this folder",
        description: "registers this folder only",
        command: "cairntrail.setupProject",
      });
    } else {
      items.push({ label: `$(info) ${reason}`, command: "cairntrail.refresh" });
    }
    const pick = await vscode.window.showQuickPick(items, { title: "Cairntrail" });
    if (pick) await vscode.commands.executeCommand(pick.command);
  }

  const stale = cli()?.ignoredSetting;
  if (stale && context.globalState.get<string>("cairntrail.staleCliNotice") !== stale) {
    void context.globalState.update("cairntrail.staleCliNotice", stale);
    void vscode.window
      .showInformationMessage(
        `Cairntrail ignores the setting cairntrail.cliPath (${stale}): this extension includes its own CLI.`,
        "Remove setting",
      )
      .then((pick) => {
        if (pick === "Remove setting") {
          void vscode.workspace
            .getConfiguration("cairntrail")
            .update("cliPath", undefined, vscode.ConfigurationTarget.Global);
        }
      });
  }
  try {
    // Keep the stable launcher (named in Claude Code's .mcp.json) pointing at this version.
    if (cli()?.source === "bundled") ensureLauncher(context.extensionPath, process.execPath);
  } catch {
    // Not writable: setting up Claude Code reports the problem when asked for.
  }

  /** Only a registered, trusted, single-folder workspace gets a server, fixed to that project. */
  const definitions = (): vscode.McpStdioServerDefinition[] => {
    const bin = cli();
    if (!project || !bin) return [];
    return [
      new vscode.McpStdioServerDefinition(
        `Cairntrail: ${project.name}`,
        bin.command,
        [...bin.args, "mcp", "--consumer", "copilot-chat", "--project", project.root],
        bin.env,
        "0.4.1", // x-release-please-version
      ),
    ];
  };

  const workspaceRoot = (): string | null => {
    const folders = vscode.workspace.workspaceFolders ?? [];
    // A saved .code-workspace that holds exactly one folder is as unambiguous as that folder.
    if (folders.length !== 1) return null;
    const f = folders[0];
    return f && f.uri.scheme === "file" ? f.uri.fsPath : null;
  };

  async function detect(): Promise<void> {
    const bin = cli();
    const root = workspaceRoot();
    const before = project?.id ?? null;
    if (!vscode.workspace.isTrusted) {
      project = null;
      state = "untrusted";
      reason = "workspace not trusted";
    } else if (!bin) {
      project = null;
      state = "nocli";
      reason =
        "the Cairntrail CLI is missing from this install: reinstall the extension or set cairntrail.cliPath";
    } else if (!root) {
      project = null;
      state = "multi";
      reason =
        "open exactly one folder (a workspace with several folders is ambiguous and not scoped)";
    } else {
      const r = await run(bin, ["project", "which", root, "--json"]);
      project = r.code === 0 ? (JSON.parse(r.stdout) as ProjectRecord) : null;
      state = project ? "ready" : "unregistered";
      reason = project ? "registered" : `${basename(root)} is not set up for Cairntrail yet`;
    }
    await vscode.commands.executeCommand("setContext", "cairntrail.state", state);
    if ((project?.id ?? null) !== before) changed.fire();
    await render();
    if (state === "unregistered" && root && !offered) {
      offered = true;
      void offerSetup(root);
    }
  }

  async function render(): Promise<void> {
    const bin = cli();
    if (!project || !bin) {
      bar.text =
        state === "unregistered" ? "$(add) Cairntrail: set up" : "$(circle-slash) Cairntrail";
      bar.tooltip = `${reason}. Click for options.`;
      // An empty tree shows the view's welcome content, which has the actions.
      tree.set([]);
      bar.show();
      return;
    }
    const r = await run(bin, ["status", "--json", "--project", project.root]);
    if (r.code !== 0) {
      bar.text = "$(warning) Cairntrail";
      bar.tooltip = r.stderr;
      tree.set([leaf("Status failed", r.stderr.slice(0, 200))]);
      bar.show();
      return;
    }
    const s = JSON.parse(r.stdout) as Status;
    const fresh = s.freshness.indexedAt ? (s.freshness.stale ? "stale" : "fresh") : "never indexed";
    bar.text = `$(${s.freshness.stale ? "history" : "check"}) Cairntrail: ${s.project.name} · rev ${s.ledgerHead} · ${fresh}`;
    bar.tooltip = `Scope: ${s.project.root}\nClick for options: open the monitor, refresh context, copy the prompt.`;
    bar.show();
    const cov = (s.admission?.coverage ?? []).map((c) =>
      leaf(
        c.label,
        `${c.admitted} admitted · ${c.quarantined} quarantined · ${c.rejected} rejected`,
        `${c.warnings} parser warning(s)`,
      ),
    );
    const consumers = Object.values(s.consumers).map((c) =>
      leaf(c.consumer, `rev ${c.acquiredRev}`, c.acquiredAt),
    );
    tree.set([
      group("Scope", [
        leaf("Project", s.project.name),
        leaf("Root", s.project.root, s.project.root),
      ]),
      group("Freshness", [
        leaf("Index", fresh, s.freshness.indexedAt ?? "never"),
        leaf(
          "Ledger head",
          `rev ${s.ledgerHead}`,
          s.ledgerChainBrokenAt
            ? `hash chain broken at ${s.ledgerChainBrokenAt}`
            : s.ledgerUnreadableLine
              ? `ledger line ${s.ledgerUnreadableLine} is unreadable; publishing is refused`
              : "hash chain verified",
        ),
      ]),
      group("Sources", cov.length ? cov : [leaf("Not ingested yet")]),
      group("Consumer revisions", consumers.length ? consumers : [leaf("None yet")]),
    ]);
  }

  context.subscriptions.push(
    bar,
    changed,
    vscode.window.registerTreeDataProvider("cairntrail.status", tree),
    vscode.lm.registerMcpServerDefinitionProvider("cairntrail.mcp", {
      onDidChangeMcpServerDefinitions: changed.event,
      provideMcpServerDefinitions: () => definitions(),
    }),
    vscode.commands.registerCommand("cairntrail.menu", menu),
    vscode.commands.registerCommand("cairntrail.setupProject", setupProject),
    vscode.commands.registerCommand("cairntrail.setupClaudeCode", setupClaudeCode),
    vscode.commands.registerCommand("cairntrail.refresh", async () => {
      await detect();
      const bin = cli();
      if (!project || !bin) {
        void vscode.window.showWarningMessage(`Cairntrail: ${reason}`);
        return;
      }
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Window,
          title: "Cairntrail: reading this project's transcripts",
        },
        () => run(bin, ["ingest", "--project", (project as ProjectRecord).root]),
      );
      await render();
      // An open conversation only learns about new work when the agent calls the tool:
      // pre-fill the prompt so the user sends it explicitly.
      await vscode.commands.executeCommand("workbench.action.chat.open", {
        query: REFRESH_PROMPT,
        isPartialQuery: true,
      });
    }),
    vscode.commands.registerCommand("cairntrail.copyRefreshPrompt", async () => {
      await vscode.env.clipboard.writeText(REFRESH_PROMPT);
      void vscode.window.showInformationMessage("Cairntrail: refresh prompt copied.");
    }),
    vscode.commands.registerCommand("cairntrail.openMonitor", async () => {
      const bin = cli();
      if (!project || !bin) {
        void vscode.window.showWarningMessage(`Cairntrail: ${reason}`);
        return;
      }
      monitor?.kill();
      const child = spawn(bin.command, [...bin.args, "monitor", "--project", project.root], {
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, ...bin.env },
      });
      monitor = child;
      const url = await new Promise<string | null>((resolve) => {
        let buf = "";
        const t = setTimeout(() => resolve(null), 15_000);
        child.stdout?.on("data", (d: Buffer) => {
          buf += d.toString();
          const m = buf.match(/http:\/\/127\.0\.0\.1:\d+\//);
          if (m) {
            clearTimeout(t);
            resolve(m[0]);
          }
        });
        child.on("exit", () => resolve(null));
      });
      if (url) {
        const where = vscode.workspace.getConfiguration("cairntrail").get<string>("openMonitorIn");
        if (where === "browser") {
          await vscode.env.openExternal(vscode.Uri.parse(url));
        } else {
          try {
            await vscode.commands.executeCommand("simpleBrowser.show", url);
          } catch {
            await vscode.env.openExternal(vscode.Uri.parse(url));
          }
        }
      } else void vscode.window.showErrorMessage("Cairntrail: monitor did not start");
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => void detect()),
    vscode.workspace.onDidGrantWorkspaceTrust(() => void detect()),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("cairntrail")) void detect();
    }),
    { dispose: () => monitor?.kill() },
  );
  const timer = setInterval(() => void render(), 60_000);
  context.subscriptions.push({ dispose: () => clearInterval(timer) });
  void detect();
  return {
    detect,
    project: () => project,
    reason: () => reason,
    definitions,
    statusText: () => bar.text,
  };
}

export function deactivate(): void {}
