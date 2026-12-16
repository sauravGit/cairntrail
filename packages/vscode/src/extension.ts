import { type ChildProcess, execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import * as vscode from "vscode";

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

/** Absolute path of the CLI: setting, then the installer's location. Never a shell lookup. */
export function resolveCli(setting: string | undefined, home = homedir()): string | null {
  if (setting) return existsSync(setting) ? setting : null;
  const candidate = join(home, ".local", "bin", "cairntrail");
  return existsSync(candidate) ? candidate : null;
}

function run(
  cli: string,
  args: string[],
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(
      cli,
      args,
      { timeout: 120_000, maxBuffer: 16 * 1024 * 1024 },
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
  bar.command = "cairntrail.refresh";
  bar.name = "Cairntrail";
  let project: ProjectRecord | null = null;
  let reason = "starting";
  let monitor: ChildProcess | null = null;

  const cli = () =>
    resolveCli(vscode.workspace.getConfiguration("cairntrail").get<string>("cliPath") || undefined);

  /** Only a registered, trusted, single-folder workspace gets a server, fixed to that project. */
  const definitions = (): vscode.McpStdioServerDefinition[] => {
    const bin = cli();
    if (!project || !bin) return [];
    return [
      new vscode.McpStdioServerDefinition(
        `Cairntrail: ${project.name}`,
        bin,
        ["mcp", "--consumer", "copilot-chat", "--project", project.root],
        {},
        "0.3.1", // x-release-please-version
      ),
    ];
  };

  const workspaceRoot = (): string | null => {
    const folders = vscode.workspace.workspaceFolders ?? [];
    if (vscode.workspace.workspaceFile || folders.length !== 1) return null;
    const f = folders[0];
    return f && f.uri.scheme === "file" ? f.uri.fsPath : null;
  };

  async function detect(): Promise<void> {
    const bin = cli();
    const root = workspaceRoot();
    const before = project?.id ?? null;
    if (!vscode.workspace.isTrusted) {
      project = null;
      reason = "workspace not trusted";
    } else if (!bin) {
      project = null;
      reason = "CLI not found: run the Cairntrail installer or set cairntrail.cliPath";
    } else if (!root) {
      project = null;
      reason = "open exactly one folder (multi-root workspaces are ambiguous and not scoped)";
    } else {
      const r = await run(bin, ["project", "which", root, "--json"]);
      project = r.code === 0 ? (JSON.parse(r.stdout) as ProjectRecord) : null;
      reason = project
        ? "registered"
        : `not a registered project: register with 'cairntrail project add ${root}'`;
    }
    if ((project?.id ?? null) !== before) changed.fire();
    await render();
  }

  async function render(): Promise<void> {
    const bin = cli();
    if (!project || !bin) {
      bar.text = "$(circle-slash) Cairntrail";
      bar.tooltip = reason;
      tree.set([leaf("Not active", undefined, reason), leaf(reason)]);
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
    bar.tooltip = `Scope: ${s.project.root}\nClick to refresh context for Copilot Chat.`;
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
      const child = spawn(bin, ["monitor", "--project", project.root], {
        stdio: ["ignore", "pipe", "pipe"],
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
      if (url) await vscode.env.openExternal(vscode.Uri.parse(url));
      else void vscode.window.showErrorMessage("Cairntrail: monitor did not start");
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
