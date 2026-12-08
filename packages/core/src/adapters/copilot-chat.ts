import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir, platform } from "node:os";
import { join } from "node:path";
import { canonicalPath, fileUriToPath } from "../paths.js";
import { readJsonl, warningsFor } from "./jsonl.js";
import type { SourceAdapter, SourceFile } from "./types.js";

/**
 * VS Code GitHub Copilot Chat transcripts (not Copilot CLI).
 * Layout under each VS Code `User` dir:
 *   workspaceStorage/<id>/workspace.json            {"folder": uri} or {"workspace": uri}
 *   workspaceStorage/<id>/chatSessions/<sid>.jsonl  (pre-1.109: <sid>.json)
 *   workspaceStorage/<id>/GitHub.copilot-chat/transcripts/<sid>.jsonl
 * Empty-window chats (globalStorage/emptyWindowChatSessions) carry no folder and are
 * never admitted. Verified against: docs/validation/copilot-chat.md.
 */
export const copilotChatAdapter: SourceAdapter = {
  id: "copilot-chat",
  label: "GitHub Copilot Chat (VS Code)",
  engineStore: "copilot-chat",
  defaultRoots(env) {
    if (env.CAIRNTRAIL_VSCODE_USER_DIRS) {
      return env.CAIRNTRAIL_VSCODE_USER_DIRS.split(":").filter(Boolean);
    }
    const home = env.HOME ?? homedir();
    const hosts = ["Code", "Code - Insiders"];
    const base =
      platform() === "darwin"
        ? join(home, "Library", "Application Support")
        : platform() === "win32"
          ? (env.APPDATA ?? join(home, "AppData", "Roaming"))
          : (env.XDG_CONFIG_HOME ?? join(home, ".config"));
    return hosts.map((h) => join(base, h, "User")).filter((d) => existsSync(d));
  },
  discover(roots, cache) {
    const out: SourceFile[] = [];
    roots.forEach((userDir, rootIdx) => {
      const wsRoot = join(userDir, "workspaceStorage");
      let ids: string[] = [];
      try {
        ids = readdirSync(wsRoot);
      } catch {
        return;
      }
      for (const id of ids) {
        const wsDir = join(wsRoot, id);
        const ws = readWorkspace(join(wsDir, "workspace.json"));
        const files = [
          ...listDir(join(wsDir, "chatSessions"), [".jsonl", ".json"]).map((f) => ({
            f,
            rel: `chatSessions/${f}`,
          })),
          ...listDir(join(wsDir, "GitHub.copilot-chat", "transcripts"), [".jsonl"]).map((f) => ({
            f,
            rel: `GitHub.copilot-chat/transcripts/${f}`,
          })),
        ];
        for (const { rel } of files) {
          const path = join(wsDir, rel);
          // A sibling .json is the older flat form; VS Code reads the .jsonl first.
          if (path.endsWith(".json") && existsSync(`${path}l`)) continue;
          const st = statSync(path);
          const hit = cache?.get(path);
          if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) {
            out.push(hit.file);
            continue;
          }
          const sf = readCopilotFile(
            path,
            `${rootIdx}/workspaceStorage/${id}/${rel}`,
            ws,
            id,
            rootIdx,
          );
          sf.size = st.size;
          sf.mtimeMs = st.mtimeMs;
          cache?.set(path, { size: st.size, mtimeMs: st.mtimeMs, file: sf });
          out.push(sf);
        }
      }
    });
    return out;
  },
  engineEnv(mirrorRoot) {
    // Each source User dir is mirrored to <mirror>/<index>; the engine takes a list.
    const dirs = existsSync(mirrorRoot)
      ? readdirSync(mirrorRoot).map((d) => join(mirrorRoot, d))
      : [];
    return { DEJA_COPILOT_CHAT_ROOTS: dirs.length ? dirs.join(":") : join(mirrorRoot, "0") };
  },
};

interface WorkspaceInfo {
  folder: string | null;
  multiRoot: boolean;
  path: string;
  exists: boolean;
  warning?: string;
}

function readWorkspace(path: string): WorkspaceInfo {
  if (!existsSync(path)) return { folder: null, multiRoot: false, path, exists: false };
  try {
    const m = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    if (typeof m.folder === "string") {
      const p = fileUriToPath(m.folder);
      return {
        folder: p ? canonicalPath(p) : null,
        multiRoot: false,
        path,
        exists: true,
        ...(p ? {} : { warning: `workspace folder is not a local file URI` }),
      };
    }
    if (typeof m.workspace === "string")
      return { folder: null, multiRoot: true, path, exists: true };
    return {
      folder: null,
      multiRoot: false,
      path,
      exists: true,
      warning: "workspace.json has no folder",
    };
  } catch {
    return {
      folder: null,
      multiRoot: false,
      path,
      exists: true,
      warning: "workspace.json unreadable",
    };
  }
}

function listDir(dir: string, exts: string[]): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile() && exts.some((x) => e.name.endsWith(x)))
      .map((e) => e.name);
  } catch {
    return [];
  }
}

export function readCopilotFile(
  path: string,
  mirrorRel: string,
  ws: WorkspaceInfo,
  wsId: string,
  rootIdx: number,
): SourceFile {
  const warnings: string[] = ws.warning ? [ws.warning] : [];
  const paths = new Set<string>();
  if (ws.folder) paths.add(ws.folder);
  let sessionId =
    path
      .split("/")
      .pop()
      ?.replace(/\.jsonl?$/, "") ?? "unknown";
  let unparseable = false;
  try {
    const records = path.endsWith(".jsonl")
      ? (() => {
          const r = readJsonl(path);
          warnings.push(...warningsFor(r));
          return r.records;
        })()
      : [JSON.parse(readFileSync(path, "utf8"))];
    for (const rec of records) {
      if (!rec || typeof rec !== "object") continue;
      const o = rec as Record<string, unknown>;
      // chatSessions log: {"kind":0,"v":{sessionId, workingDirectory}}; flat .json: same keys at top.
      const state = (o.kind === 0 && o.v && typeof o.v === "object" ? o.v : o) as Record<
        string,
        unknown
      >;
      if (typeof state.workingDirectory === "string") {
        const p = fileUriToPath(state.workingDirectory) ?? state.workingDirectory;
        if (p.startsWith("/") || /^[A-Za-z]:/.test(p)) paths.add(canonicalPath(p));
      }
      if (typeof state.sessionId === "string") sessionId = state.sessionId;
      if (o.type === "session.start" && o.data && typeof o.data === "object") {
        const d = o.data as Record<string, unknown>;
        if (typeof d.sessionId === "string") sessionId = d.sessionId;
      }
    }
    if (records.length === 0) unparseable = true;
  } catch (e) {
    unparseable = true;
    warnings.push(`read failed: ${(e as Error).message}`);
  }
  return {
    adapter: "copilot-chat",
    sessionId,
    path,
    mirrorRel,
    companions: ws.exists
      ? [{ path: ws.path, mirrorRel: `${rootIdx}/workspaceStorage/${wsId}/workspace.json` }]
      : [],
    signals: { paths: [...paths].sort(), multiRoot: ws.multiRoot, unparseable },
    warnings,
    size: 0,
    mtimeMs: 0,
  };
}
