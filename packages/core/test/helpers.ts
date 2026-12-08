import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claudeCodeAdapter, copilotChatAdapter } from "../src/adapters/index.js";
import type { ProjectRecord } from "../src/contracts.js";
import { registerProject } from "../src/projects.js";

export interface Sandbox {
  base: string;
  env: NodeJS.ProcessEnv;
  claudeRoot: string;
  vscodeUser: string;
  code: string;
  roots: Record<string, string[]>;
}

/** A throwaway machine: HOME, Cairntrail data, Claude store and VS Code user dir under one temp dir. */
export function sandbox(): Sandbox {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), "cairntrail-test-")));
  const home = join(base, "home");
  const claudeRoot = join(home, ".claude", "projects");
  const vscodeUser = join(home, "Library", "Application Support", "Code", "User");
  const code = join(home, "Documents", "code");
  for (const d of [claudeRoot, vscodeUser, code]) mkdirSync(d, { recursive: true });
  const env: NodeJS.ProcessEnv = {
    HOME: home,
    CAIRNTRAIL_HOME: join(base, "data"),
    CAIRNTRAIL_CLAUDE_ROOT: claudeRoot,
    CAIRNTRAIL_VSCODE_USER_DIRS: vscodeUser,
    PATH: process.env.PATH,
  };
  return {
    base,
    env,
    claudeRoot,
    vscodeUser,
    code,
    roots: { [claudeCodeAdapter.id]: [claudeRoot], [copilotChatAdapter.id]: [vscodeUser] },
  };
}

export function mkProject(sb: Sandbox, rel: string): string {
  const p = join(sb.code, rel);
  mkdirSync(p, { recursive: true });
  return p;
}

export function register(sb: Sandbox, rel: string): ProjectRecord {
  return registerProject(mkProject(sb, rel), undefined, sb.env);
}

export function encodeClaudeDir(cwd: string): string {
  return cwd.replace(/[^A-Za-z0-9]/g, "-");
}

export interface Msg {
  role: "user" | "assistant";
  text: string;
  cwd?: string;
}

export function claudeSession(
  sb: Sandbox,
  id: string,
  cwd: string,
  msgs: Msg[],
  opts: { trailingPartial?: string } = {},
): string {
  const dir = join(sb.claudeRoot, encodeClaudeDir(cwd));
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${id}.jsonl`);
  const t0 = Date.parse("2026-11-01T10:00:00Z");
  const lines = msgs.map((m, i) =>
    JSON.stringify({
      type: m.role,
      sessionId: id,
      cwd: m.cwd ?? cwd,
      timestamp: new Date(t0 + i * 1000).toISOString(),
      message:
        m.role === "user"
          ? { role: "user", content: m.text }
          : { role: "assistant", content: [{ type: "text", text: m.text }] },
    }),
  );
  writeFileSync(file, `${lines.join("\n")}\n${opts.trailingPartial ?? ""}`);
  return file;
}

export function appendClaude(file: string, id: string, cwd: string, text: string): void {
  appendFileSync(
    file,
    `${JSON.stringify({ type: "user", sessionId: id, cwd, timestamp: new Date().toISOString(), message: { role: "user", content: text } })}\n`,
  );
}

export function copilotSession(
  sb: Sandbox,
  wsId: string,
  workspace: { folder?: string; workspace?: string },
  id: string,
  turns: { user: string; reply: string }[],
): string {
  const wsDir = join(sb.vscodeUser, "workspaceStorage", wsId);
  mkdirSync(join(wsDir, "chatSessions"), { recursive: true });
  const ws: Record<string, string> = {};
  if (workspace.folder) ws.folder = `file://${workspace.folder}`;
  if (workspace.workspace) ws.workspace = `file://${workspace.workspace}`;
  writeFileSync(join(wsDir, "workspace.json"), JSON.stringify(ws));
  const file = join(wsDir, "chatSessions", `${id}.jsonl`);
  const t0 = Date.parse("2026-11-01T11:00:00Z");
  const lines = [
    JSON.stringify({
      kind: 0,
      v: {
        version: 3,
        sessionId: id,
        creationDate: t0,
        requests: [],
        ...(workspace.folder ? { workingDirectory: `file://${workspace.folder}` } : {}),
      },
    }),
    ...turns.map((t, i) =>
      JSON.stringify({
        kind: 2,
        k: ["requests"],
        v: [
          {
            requestId: `request_${i + 1}`,
            timestamp: t0 + (i + 1) * 60_000,
            message: { text: t.user },
            response: [{ value: t.reply }],
          },
        ],
      }),
    ),
  ];
  writeFileSync(file, `${lines.join("\n")}\n`);
  return file;
}
