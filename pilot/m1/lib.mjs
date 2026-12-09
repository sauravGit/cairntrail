// Shared helpers for the milestone 1 deciding experiment: a throwaway machine (HOME, code
// folders, agent stores) under one temp directory, synthetic Claude Code and Copilot Chat
// transcripts, and a minimal MCP stdio client. Nothing here reads the real HOME.
import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function machine(label) {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), `cairn-m1-${label}-`)));
  const home = join(base, "home");
  const code = join(home, "code");
  const claudeRoot = join(home, ".claude", "projects");
  const vscodeUser = join(home, "Library", "Application Support", "Code", "User");
  for (const d of [code, claudeRoot, vscodeUser]) mkdirSync(d, { recursive: true });
  return { base, home, code, claudeRoot, vscodeUser };
}

/** A git checkout with an origin remote and one commit. */
export function repo(m, rel, remote) {
  const root = join(m.code, rel);
  mkdirSync(root, { recursive: true });
  const git = (...a) =>
    execFileSync("git", ["-C", root, ...a], {
      env: { ...process.env, HOME: m.home, GIT_CONFIG_NOSYSTEM: "1" },
      stdio: "ignore",
    });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "pilot@example.invalid");
  git("config", "user.name", "pilot");
  if (remote) git("remote", "add", "origin", remote);
  writeFileSync(join(root, "README.md"), `# ${rel}\n`);
  git("add", ".");
  git("commit", "-q", "-m", "init");
  return root;
}

const encode = (cwd) => cwd.replace(/[^A-Za-z0-9]/g, "-");
let clock = Date.parse("2026-11-01T10:00:00Z");
const tick = () => {
  clock += 1000;
  return new Date(clock).toISOString();
};

/** Claude Code transcript (~/.claude/projects/<encoded cwd>/<id>.jsonl). Returns the file. */
export function claudeSession(m, id, cwd, msgs) {
  const dir = join(m.claudeRoot, encode(cwd));
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${id}.jsonl`);
  for (const [role, text] of msgs) appendClaude(file, id, cwd, role, text);
  return file;
}

export function appendClaude(file, id, cwd, role, text) {
  appendFileSync(
    file,
    `${JSON.stringify({
      type: role,
      sessionId: id,
      cwd,
      timestamp: tick(),
      message:
        role === "user"
          ? { role: "user", content: text }
          : { role: "assistant", content: [{ type: "text", text }] },
    })}\n`,
  );
}

/** VS Code Copilot Chat session (workspaceStorage/<ws>/chatSessions/<id>.jsonl). */
export function copilotSession(m, wsId, folder, id, turns) {
  const wsDir = join(m.vscodeUser, "workspaceStorage", wsId);
  mkdirSync(join(wsDir, "chatSessions"), { recursive: true });
  writeFileSync(join(wsDir, "workspace.json"), JSON.stringify({ folder: `file://${folder}` }));
  const file = join(wsDir, "chatSessions", `${id}.jsonl`);
  const t0 = Date.parse(tick());
  writeFileSync(
    file,
    `${JSON.stringify({ kind: 0, v: { version: 3, sessionId: id, creationDate: t0, requests: [], workingDirectory: `file://${folder}` } })}\n`,
  );
  for (const [i, t] of turns.entries()) appendCopilot(file, i, t);
  return file;
}

export function appendCopilot(file, i, t) {
  appendFileSync(
    file,
    `${JSON.stringify({
      kind: 2,
      k: ["requests"],
      v: [
        {
          requestId: `request_${i + 1}`,
          timestamp: Date.parse(tick()),
          message: { text: t.user },
          response: [{ value: t.reply }],
        },
      ],
    })}\n`,
  );
}

/**
 * Minimal MCP client over stdio (newline-delimited JSON-RPC). Starts the server, initializes,
 * runs the given tool calls in order and returns their text results.
 */
export async function mcpCalls(cmd, args, env, calls, { cwd } = {}) {
  const child = spawn(cmd, args, { env, cwd, stdio: ["pipe", "pipe", "pipe"] });
  let buf = "";
  let stderr = "";
  const waiters = new Map();
  child.stderr.on("data", (d) => {
    stderr += d;
  });
  child.stdout.on("data", (d) => {
    buf += d;
    let i = buf.indexOf("\n");
    while (i >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      i = buf.indexOf("\n");
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      if (msg.id !== undefined && waiters.has(msg.id)) {
        waiters.get(msg.id)(msg);
        waiters.delete(msg.id);
      }
    }
  });
  let next = 1;
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      const id = next++;
      const timer = setTimeout(
        () => reject(new Error(`MCP ${method} timed out; stderr: ${stderr.slice(-400)}`)),
        60_000,
      );
      waiters.set(id, (m) => {
        clearTimeout(timer);
        resolve(m);
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  await request("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "cairn-m1-pilot", version: "0" },
  });
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
  const tools = (await request("tools/list", {})).result?.tools ?? [];
  const results = [];
  for (const [name, a] of calls) {
    const r = await request("tools/call", { name, arguments: a });
    const text = r.error
      ? `ERROR ${r.error.message}`
      : (r.result?.content ?? []).map((c) => c.text ?? "").join("\n");
    results.push({ name, args: a, isError: Boolean(r.error || r.result?.isError), text });
  }
  child.stdin.end();
  child.kill();
  return {
    tools: tools.map((t) => ({ name: t.name, args: Object.keys(t.inputSchema?.properties ?? {}) })),
    results,
  };
}

/** Facts are unique tokens so recovery can be checked exactly, not by paraphrase. */
// A stored fact carries a "~ok" proof suffix that queries never contain, so a search tool
// that echoes the query back cannot be mistaken for one that found the fact.
export const proof = (q) => `${q}~ok`;

export function facts(scenario, dir) {
  const t = (k) => proof(`${scenario}-${k}-${dir}`);
  return {
    decision: { token: t("DEC"), text: `use a token bucket for the limiter (${t("DEC")})` },
    reason: { token: t("WHY"), text: `clients send bursts after reconnect (${t("WHY")})` },
    rejected: {
      token: t("REJ"),
      text: `fixed window counter: double bursts at window edges (${t("REJ")})`,
    },
    next: { token: t("NXT"), text: `add a Redis-backed bucket store (${t("NXT")})` },
  };
}

export const has = (text, token) => String(text ?? "").includes(token);
