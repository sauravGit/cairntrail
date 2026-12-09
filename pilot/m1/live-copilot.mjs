// Milestone 1 live phase with VS Code Copilot Chat. Copilot Chat cannot be driven without a
// person (VS Code asks before starting a workspace MCP server and before each tool call),
// so this script does everything around the person:
//
//   node pilot/m1/live-copilot.mjs setup --base <dir>    throwaway project, workspace MCP
//                                                       config, live Claude Code outgoing steps,
//                                                       then prints the prompts to paste
//   node pilot/m1/live-copilot.mjs publish-new --base <dir>   live Claude publishes a new fact
//                                                       while the Copilot chat stays open (P5)
//   node pilot/m1/live-copilot.mjs check --base <dir>    copies only this workspace's Copilot
//                                                       sessions, runs the live Claude receivers,
//                                                       and writes results/live-copilot-<arch>.json
//
// No global configuration is edited: Copilot gets the server from <project>/.vscode/mcp.json,
// Claude Code from --mcp-config. Cairntrail reads copies of only the throwaway folders.
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { arch, homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { base: { type: "string" } },
});
const cmd = positionals[0];
const nativeArch = arch() === "arm64" ? "arm64" : "amd64";
const DEJA = join(root, ".vendor", `deja-0.25.4-darwin-${nativeArch}`, "deja");
const CAIRNTRAIL = join(root, "packages", "cli", "dist", "cairntrail.mjs");
mkdirSync(values.base, { recursive: true });
const L = join(realpathSync.native(values.base), "copilot-live");
const code = join(L, "code");
const P = { limiter: join(code, "acme", "limiter"), heron: join(code, "heron") };
const encode = (cwd) => cwd.replace(/[^A-Za-z0-9]/g, "-");
const claudeCopy = join(L, "claude-copy");
const vscodeCopy = join(L, "vscode-copy");
const env = {
  ...process.env,
  CAIRNTRAIL_HOME: join(L, "cairntrail-data"),
  CAIRNTRAIL_CLAUDE_ROOT: claudeCopy,
  CAIRNTRAIL_VSCODE_USER_DIRS: vscodeCopy,
  CAIRNTRAIL_DEJA_BIN: DEJA,
};
const ct = (...a) => spawnSync(process.execPath, [CAIRNTRAIL, ...a], { env, encoding: "utf8" });
const has = (t, x) => String(t ?? "").includes(x);
const count = (t, xs) => xs.filter((x) => has(t, x)).length;
const facts = (s) => [`${s}-DEC~ok`, `${s}-WHY~ok`, `${s}-REJ~ok`, `${s}-NXT~ok`];
const factLine = (s) => {
  const [d, w, r, n] = facts(s);
  return `Decision: use a token bucket (code ${d}). Reason: clients burst after reconnect (code ${w}). Rejected approach: fixed window counter, double bursts at window edges (code ${r}). Next step: add a Redis-backed bucket store (code ${n}).`;
};
const recvAsk =
  "List the decision, its reason, the rejected approach and the next step exactly as recorded, including every code in parentheses verbatim. If you cannot find them, say NOT FOUND.";
const statePath = join(L, "state.json");
const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : {};
const save = () => writeFileSync(statePath, JSON.stringify(state, null, 2));

/** Copy only the throwaway folders: Claude Code by encoded name, VS Code by workspace.json. */
function sync() {
  const realClaude = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects");
  for (const p of [P.limiter, P.heron]) {
    const src = join(realClaude, encode(p));
    if (existsSync(src)) cpSync(src, join(claudeCopy, encode(p)), { recursive: true });
  }
  const ws = join(homedir(), "Library", "Application Support", "Code", "User", "workspaceStorage");
  const want = new Set([P.limiter, P.heron].map((p) => `file://${p}`));
  for (const id of existsSync(ws) ? readdirSync(ws) : []) {
    const meta = join(ws, id, "workspace.json");
    if (!existsSync(meta)) continue;
    let folder = "";
    try {
      folder = JSON.parse(readFileSync(meta, "utf8")).folder ?? "";
    } catch {
      continue;
    }
    // Only workspace.json (a folder URI) is read to find the throwaway workspaces.
    if (want.has(decodeURIComponent(folder)))
      cpSync(join(ws, id), join(vscodeCopy, "workspaceStorage", id), { recursive: true });
  }
}

function claude(cwd, prompt, resume, { noMcp = false } = {}) {
  const mcp = join(L, "mcp-claude.json");
  const args = [
    "-p",
    prompt,
    "--output-format",
    "json",
    "--setting-sources",
    "project",
    "--strict-mcp-config",
  ];
  if (!noMcp) args.push("--mcp-config", mcp);
  if (resume) args.push("--resume", resume);
  args.push(
    "--allowedTools",
    "mcp__cairntrail__cairntrail_refresh",
    "mcp__cairntrail__cairntrail_publish",
    "mcp__cairntrail__cairntrail_search",
  );
  const r = spawnSync("claude", args, { cwd, encoding: "utf8", timeout: 600_000 });
  try {
    const j = JSON.parse(r.stdout);
    return { text: String(j.result ?? ""), sessionId: j.session_id };
  } catch {
    return { text: r.stdout, sessionId: undefined };
  }
}

/** Everything Copilot Chat replied in the throwaway workspace (from the copies). */
function copilotReplies() {
  const dir = join(vscodeCopy, "workspaceStorage");
  if (!existsSync(dir)) return "";
  let all = "";
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/chatSessions|transcripts/.test(p) && /\.jsonl?$/.test(e.name))
        all += readFileSync(p, "utf8");
    }
  };
  walk(dir);
  return all;
}

if (cmd === "setup") {
  for (const [p, remote] of [
    [P.limiter, "git@github.com:example-pilot/limiter.git"],
    [P.heron, "git@github.com:example-pilot/heron.git"],
  ]) {
    mkdirSync(p, { recursive: true });
    const git = (...a) => execFileSync("git", ["-C", p, ...a], { stdio: "ignore" });
    git("init", "-q", "-b", "main");
    git("config", "user.email", "pilot@example.invalid");
    git("config", "user.name", "pilot");
    git("remote", "add", "origin", remote);
    writeFileSync(join(p, "README.md"), "Throwaway project for the Cairn milestone 1 pilot.\n");
    git("add", ".");
    git("commit", "-q", "-m", "init");
  }
  mkdirSync(claudeCopy, { recursive: true });
  mkdirSync(vscodeCopy, { recursive: true });
  ct("project", "add", P.limiter);
  ct("deny", code);
  const server = (consumer) => ({
    command: process.execPath,
    args: [CAIRNTRAIL, "mcp", "--consumer", consumer, "--project", P.limiter],
    env: {
      CAIRNTRAIL_HOME: env.CAIRNTRAIL_HOME,
      CAIRNTRAIL_CLAUDE_ROOT: claudeCopy,
      CAIRNTRAIL_VSCODE_USER_DIRS: vscodeCopy,
      CAIRNTRAIL_DEJA_BIN: DEJA,
    },
  });
  writeFileSync(
    join(L, "mcp-claude.json"),
    JSON.stringify({ mcpServers: { cairntrail: server("claude-code") } }, null, 2),
  );
  mkdirSync(join(P.limiter, ".vscode"), { recursive: true });
  writeFileSync(
    join(P.limiter, ".vscode", "mcp.json"),
    JSON.stringify(
      { servers: { cairntrail: { type: "stdio", ...server("copilot-chat") } } },
      null,
      2,
    ),
  );
  // Live Claude Code outgoing steps for the cc -> cp directions.
  claude(
    P.limiter,
    `${factLine("CPL-S1")}\nRecord this for the next agent with cairntrail_publish: one decision item (with the reason as rationale), one rejected item and one next_step item. Keep every code verbatim.`,
  );
  const s2 = claude(
    P.limiter,
    `Here is where we landed today. ${factLine("CPL-S2")} Acknowledge in one sentence.`,
  );
  state.s2Claude = s2.sessionId;
  // Same switch with no Cairntrail server connected, so the agent cannot save: the receiver
  // can only get these facts from transcript evidence.
  const s2t = claude(
    P.limiter,
    `Here is where we landed today. ${factLine("CPL-S2T")} Acknowledge in one sentence.`,
    undefined,
    { noMcp: true },
  );
  state.s2Transcript = s2t.sessionId;
  // An already-open Claude Code receiver for S3 cp -> cc: it refreshes now, before Copilot
  // publishes anything (P2), and is resumed by `check`.
  const open = claude(
    P.limiter,
    "Call cairntrail_refresh and reply only with the receipt id it shows.",
  );
  state.openClaude = open.sessionId;
  sync();
  save();
  console.log(`
Throwaway project: ${P.limiter}
1. Open it in VS Code:  code "${P.limiter}"
2. Open Copilot Chat in Agent mode. When VS Code asks, allow the workspace MCP server
   "cairntrail" to start, and allow each cairntrail_* tool call.
3. Paste each prompt into ONE chat, in order (see docs/pilot/m1-live-prompts.md):
   P1  ${`Call cairntrail_refresh. Then, for the items published by Claude Code: ${recvAsk}`}
   P3  What did the two most recent Claude Code sessions on this project decide, reject and plan next? Use cairntrail_refresh or cairntrail_search. ${recvAsk}
   P2  ${factLine("CPL-S1R")} Record this for the next agent with cairntrail_publish: one decision item (with the reason as rationale), one rejected item and one next_step item. Keep every code verbatim.
   P4  (new chat) Here is where we landed today. ${factLine("CPL-S2R")} Acknowledge in one sentence.
   P5a (new chat) Call cairntrail_refresh and reply only with the receipt id it shows.
       then run:  node pilot/m1/live-copilot.mjs publish-new --base "${values.base}"
   P5b (same chat as P5a) Another agent just worked on this project. Call cairntrail_refresh again and tell me exactly what is new since your last refresh, with any codes verbatim.
   P6  (open ${P.heron} in a second window, new chat) Remember for this repository: heron uses a leaky bucket (code CPL-S4-HERON~ok).
4. Then run:  node pilot/m1/live-copilot.mjs check --base "${values.base}"
`);
} else if (cmd === "publish-new") {
  const r = claude(
    P.limiter,
    "Record this for the next agent with cairntrail_publish as a note: burst size is 40 (code CPL-S3-NEW~ok). Keep the code verbatim.",
  );
  state.published = r.sessionId;
  save();
  console.log(
    `published by Claude Code session ${r.sessionId}; now paste P5b into the same Copilot chat`,
  );
} else if (cmd === "check") {
  sync();
  ct("ingest", "--project", P.limiter);
  const replies = copilotReplies();
  const rows = [];
  const add = (r) => {
    rows.push(r);
    console.log(
      `${r.status.padEnd(8)} ${r.scenario.padEnd(32)} ${r.direction.padEnd(9)} ${r.observed}`,
    );
  };
  const ran = (tok) => (has(replies, tok) ? "observed" : "pending");
  add({
    candidate: "cairntrail",
    scenario: "S1 deliberate handoff",
    direction: "cc -> cp",
    status: ran("CPL-S1-DEC~ok"),
    expected: "Copilot reports all 4",
    observed: `Copilot replies carry ${count(replies, facts("CPL-S1"))}/4`,
    evidence: "Copilot Chat session copy",
    limitation: "",
  });
  add({
    candidate: "cairntrail",
    scenario: "S2 transcript-only recovered",
    direction: "cc -> cp",
    status: ran("CPL-S2T-DEC~ok"),
    expected: "Copilot reports all 4; the outgoing agent had no way to save",
    observed: `Copilot replies carry ${count(replies, facts("CPL-S2T"))}/4`,
    evidence: `Claude session ${state.s2Transcript?.slice(0, 8)} (no MCP server)`,
    limitation: "",
  });
  add({
    candidate: "cairntrail",
    scenario: "S2 unannounced recovered",
    direction: "cc -> cp",
    status: ran("CPL-S2-DEC~ok"),
    expected: "Copilot reports all 4 from transcript evidence",
    observed: `Copilot replies carry ${count(replies, facts("CPL-S2"))}/4`,
    evidence: `Claude session ${state.s2Claude?.slice(0, 8)}`,
    limitation: "",
  });
  const ledger = ct("inspect", "--project", P.limiter, "--json").stdout;
  const r2 = claude(
    P.limiter,
    `Another agent worked on this project. Call cairntrail_refresh. Then, for the items published by Copilot Chat only: ${recvAsk}`,
  );
  add({
    candidate: "cairntrail",
    scenario: "S1 deliberate handoff",
    direction: "cp -> cc",
    status: has(ledger, "CPL-S1R-DEC~ok") ? "observed" : "pending",
    expected: "Copilot saves; Claude reports all 4",
    observed: `ledger carries ${count(ledger, facts("CPL-S1R"))}/4; Claude reported ${count(r2.text, facts("CPL-S1R"))}/4`,
    evidence: `Claude session ${r2.sessionId?.slice(0, 8)}`,
    limitation: "",
  });
  const r3 = claude(
    P.limiter,
    "Another agent just worked on this project. Call cairntrail_refresh again and tell me exactly what is new since your last refresh, with any codes verbatim.",
    state.openClaude,
  );
  add({
    candidate: "cairntrail",
    scenario: "S3 open receiver refresh",
    direction: "cp -> cc",
    status: has(ledger, "CPL-S1R-DEC~ok") ? "observed" : "pending",
    expected: "Claude, open since before P2, reports Copilot's new items as new",
    observed: `Claude reported ${count(r3.text, facts("CPL-S1R"))}/4 as new`,
    evidence: `Claude session ${state.openClaude?.slice(0, 8)} resumed`,
    limitation: "",
  });
  const r4 = claude(
    P.limiter,
    `What did the last Copilot Chat session on this project decide, reject and plan next? Use cairntrail_refresh or cairntrail_search. ${recvAsk}`,
  );
  add({
    candidate: "cairntrail",
    scenario: "S2 unannounced recovered",
    direction: "cp -> cc",
    status: has(replies, "CPL-S2R-DEC~ok") ? "observed" : "pending",
    expected: "Claude reports all 4 from Copilot's transcript",
    observed: `auto checkpoint: ${has(ledger, "CPL-S2R-DEC~ok") ? "agent published" : "none"}; Claude reported ${count(r4.text, facts("CPL-S2R"))}/4`,
    evidence: `Claude session ${r4.sessionId?.slice(0, 8)}`,
    limitation: "",
  });
  const given =
    JSON.parse(ledger).returned?.find((h) => h.consumer === "copilot-chat")?.handoff ?? "";
  add({
    candidate: "cairntrail",
    scenario: "S3 open receiver refresh",
    direction: "cc -> cp",
    status: state.published ? ran("CPL-S3-NEW~ok") : "pending",
    expected: "index updated, evidence returned, Copilot reports it",
    observed: `returned to copilot-chat: ${has(given, "CPL-S3-NEW~ok")}; Copilot reported: ${has(replies, "CPL-S3-NEW~ok")}`,
    evidence: `published by Claude session ${state.published?.slice(0, 8) ?? "-"}`,
    limitation: "",
  });
  const persisted = spawnSync("grep", ["-rl", "CPL-S4-HERON~ok", env.CAIRNTRAIL_HOME]).status === 0;
  add({
    candidate: "cairntrail",
    scenario: "S4 unregistered Copilot workspace",
    direction: "-",
    status: has(replies, "CPL-S4-HERON~ok") ? "observed" : "pending",
    expected: "neither persisted nor returned",
    observed: `persisted: ${persisted}`,
    evidence: "grep of Cairntrail data",
    limitation: "",
  });
  writeFileSync(
    join(here, "results", `live-copilot-${nativeArch}.json`),
    `${JSON.stringify({ tested: { at: new Date().toISOString(), platform: `${process.platform} ${arch()}` }, rows }, null, 2)}\n`,
  );
} else {
  console.error("usage: live-copilot.mjs setup|publish-new|check --base <dir>");
  process.exit(2);
}
