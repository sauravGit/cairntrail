// Milestone 1 live phase: real headless Claude Code (`claude -p`) sessions on a throwaway
// project with synthetic facts. No client configuration is edited: MCP servers come from
// --mcp-config with --strict-mcp-config, Handoff-CLI's hooks from --settings, and
// --setting-sources project keeps the user's own settings, hooks and plugins out.
//
// Cairntrail never reads the real ~/.claude/projects: before each step, only the throwaway
// projects' transcript folders (known encoded names) are copied into a scratch root.
//
//   node pilot/m1/live-claude.mjs --handoff <venv>/bin/handoff --base <scratch dir>
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { arch, homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const { values } = parseArgs({
  options: { handoff: { type: "string" }, base: { type: "string" }, only: { type: "string" } },
});
const nativeArch = arch() === "arm64" ? "arm64" : "amd64";
const DEJA = join(root, ".vendor", `deja-0.25.4-darwin-${nativeArch}`, "deja");
const CAIRNTRAIL = join(root, "packages", "cli", "dist", "cairntrail.mjs");
const HANDOFF = values.handoff;
mkdirSync(values.base, { recursive: true });
const BASE = realpathSync.native(values.base);
rmSync(join(BASE, "live"), { recursive: true, force: true });
const L = join(BASE, "live");
const code = join(L, "code");
const rows = [];
const log = [];

function repo(rel, remote) {
  const r = join(code, rel);
  mkdirSync(r, { recursive: true });
  const git = (...a) => execFileSync("git", ["-C", r, ...a], { stdio: "ignore" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "pilot@example.invalid");
  git("config", "user.name", "pilot");
  git("remote", "add", "origin", remote);
  writeFileSync(
    join(r, "README.md"),
    `# ${rel}\nThrowaway project for the Cairn milestone 1 pilot.\n`,
  );
  git("add", ".");
  git("commit", "-q", "-m", "init");
  return r;
}

const P = {
  limiter: repo("acme/limiter", "git@github.com:example-pilot/limiter.git"),
  clone: repo("scratch/limiter", "git@github.com:example-pilot/limiter.git"),
  heron: repo("heron", "git@github.com:example-pilot/heron.git"),
};
const encode = (cwd) => cwd.replace(/[^A-Za-z0-9]/g, "-");
const realClaude = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects");
const claudeCopy = join(L, "claude-copy");
const ALLOWED_DIRS = [P.limiter, P.clone, P.heron, code].map(encode);

/** Copy only the throwaway projects' Claude Code transcript folders. */
function syncClaude() {
  mkdirSync(claudeCopy, { recursive: true });
  for (const d of ALLOWED_DIRS) {
    const src = join(realClaude, d);
    if (existsSync(src)) cpSync(src, join(claudeCopy, d), { recursive: true });
  }
}

const cairnEnv = {
  ...process.env,
  CAIRNTRAIL_HOME: join(L, "cairntrail-data"),
  CAIRNTRAIL_CLAUDE_ROOT: claudeCopy,
  CAIRNTRAIL_VSCODE_USER_DIRS: join(L, "vscode-none"),
  CAIRNTRAIL_DEJA_BIN: DEJA,
};
mkdirSync(join(L, "vscode-none"), { recursive: true });
const ct = (...a) =>
  spawnSync(process.execPath, [CAIRNTRAIL, ...a], { env: cairnEnv, encoding: "utf8" });
const handoffHome = join(L, "handoff-data");
const handoffEnv = {
  ...process.env,
  HANDOFF_HOME: handoffHome,
  HANDOFF_NO_UPDATE_CHECK: "1",
  HANDOFF_LANG: "en",
};

function writeJson(name, obj) {
  const p = join(L, name);
  writeFileSync(p, JSON.stringify(obj, null, 2));
  return p;
}
const cairnMcp = writeJson("mcp-cairntrail.json", {
  mcpServers: {
    cairntrail: {
      command: process.execPath,
      args: [CAIRNTRAIL, "mcp", "--consumer", "claude-code", "--project", P.limiter],
      env: {
        CAIRNTRAIL_HOME: cairnEnv.CAIRNTRAIL_HOME,
        CAIRNTRAIL_CLAUDE_ROOT: claudeCopy,
        CAIRNTRAIL_VSCODE_USER_DIRS: cairnEnv.CAIRNTRAIL_VSCODE_USER_DIRS,
        CAIRNTRAIL_DEJA_BIN: DEJA,
      },
    },
  },
});
const handoffMcp =
  HANDOFF &&
  writeJson("mcp-handoff.json", {
    mcpServers: {
      handoff: {
        command: HANDOFF,
        args: ["serve"],
        env: { HANDOFF_HOME: handoffHome, HANDOFF_NO_UPDATE_CHECK: "1" },
      },
    },
  });
const hookCmd = (event) =>
  `HANDOFF_HOME='${handoffHome}' HANDOFF_NO_UPDATE_CHECK=1 '${HANDOFF}' hook claude ${event}`;
const handoffSettings =
  HANDOFF &&
  writeJson("settings-handoff-hooks.json", {
    hooks: {
      SessionStart: [{ hooks: [{ type: "command", command: hookCmd("session-start") }] }],
      Stop: [{ hooks: [{ type: "command", command: hookCmd("stop") }] }],
    },
  });

/** One real headless Claude Code turn. Returns the parsed JSON result. */
function claude(cwd, prompt, { mcp, settings, resume, allowed = [] } = {}) {
  const args = [
    "-p",
    prompt,
    "--output-format",
    "json",
    "--setting-sources",
    "project",
    "--strict-mcp-config",
  ];
  if (mcp) args.push("--mcp-config", mcp);
  if (settings) args.push("--settings", settings);
  if (resume) args.push("--resume", resume);
  if (allowed.length) args.push("--allowedTools", ...allowed);
  const t0 = Date.now();
  const r = spawnSync("claude", args, {
    cwd,
    encoding: "utf8",
    timeout: 600_000,
    env: process.env,
  });
  let j = {};
  try {
    j = JSON.parse(r.stdout);
  } catch {
    j = { result: r.stdout, is_error: true };
  }
  log.push({
    cwd,
    prompt,
    resume,
    sessionId: j.session_id,
    ms: Date.now() - t0,
    exit: r.status,
    result: j.result,
    stderr: r.stderr?.slice(-300),
  });
  return {
    text: String(j.result ?? ""),
    sessionId: j.session_id,
    isError: j.is_error || r.status !== 0,
  };
}

const has = (t, tok) => String(t ?? "").includes(tok);
const count = (t, toks) => toks.filter((x) => has(t, x)).length;
const row = (r) => {
  rows.push(r);
  console.log(
    `${r.status.padEnd(8)} ${r.candidate.padEnd(10)} ${r.scenario.padEnd(30)} ${r.direction.padEnd(14)} ${r.observed}`,
  );
};
const facts = (s) => ({
  decision: `${s}-DEC~ok`,
  reason: `${s}-WHY~ok`,
  rejected: `${s}-REJ~ok`,
  next: `${s}-NXT~ok`,
});
const factLine = (f) =>
  `Decision: use a token bucket (code ${f.decision}). Reason: clients burst after reconnect (code ${f.reason}). Rejected approach: fixed window counter, double bursts at window edges (code ${f.rejected}). Next step: add a Redis-backed bucket store (code ${f.next}).`;
const recvAsk =
  "List the decision, its reason, the rejected approach and the next step for this project exactly as recorded, including every code in parentheses verbatim. If you cannot find them, say NOT FOUND.";

// ------------------------------------------------------------ Handoff-CLI live -------
function handoffLive() {
  const C = "handoff";
  const allowed = [
    "mcp__handoff__memory_save",
    "mcp__handoff__memory_get",
    "mcp__handoff__memory_history",
  ];
  // S1 deliberate: the outgoing agent is asked to save.
  const f = facts("LIVE-H-S1");
  const out = claude(
    P.limiter,
    `${factLine(f)}\nSave this as a Handoff handoff for this project now with the memory_save tool (agent "claude-code"), keeping each code verbatim.`,
    { mcp: handoffMcp, allowed },
  );
  const hist = spawnSync(HANDOFF, ["history", "--json", "--path", P.limiter], {
    env: handoffEnv,
    encoding: "utf8",
  }).stdout;
  const recv = claude(P.limiter, `Use the Handoff memory_get tool for this project. ${recvAsk}`, {
    mcp: handoffMcp,
    allowed,
  });
  row({
    candidate: C,
    scenario: "S1 deliberate handoff",
    direction: "cc -> cc proxy",
    status: "observed",
    expected: "outgoing saves; receiver reports all 4",
    observed: `saved: ${count(hist, Object.values(f))}/4 codes in store; receiver reported ${count(recv.text, Object.values(f))}/4`,
    evidence: `sessions ${out.sessionId?.slice(0, 8)} -> ${recv.sessionId?.slice(0, 8)}`,
    limitation: "receiver is a second Claude Code session, not Copilot Chat",
  });
  // S2 unannounced with Handoff's own hooks wired as `handoff setup` would wire them.
  const f2 = facts("LIVE-H-S2");
  const histOf = () =>
    JSON.parse(
      spawnSync(HANDOFF, ["history", "--json", "--path", P.limiter, "-l", "100"], {
        env: handoffEnv,
        encoding: "utf8",
      }).stdout || "{}",
    ).handoffs ?? [];
  const before = histOf();
  const work = claude(
    P.limiter,
    `Create a file notes.txt in this folder containing one line: "limiter notes". Then reply with this summary of our discussion: ${factLine(f2)}`,
    {
      mcp: handoffMcp,
      settings: handoffSettings,
      allowed: [...allowed, "Write", "Edit"],
    },
  );
  const after = histOf();
  const written = after.length > before.length;
  // Who triggered the save: read the event order of this (throwaway) session's transcript.
  const order = [];
  try {
    const file = join(realClaude, encode(P.limiter), `${work.sessionId}.jsonl`);
    for (const line of readFileSync(file, "utf8").trim().split("\n")) {
      const l = JSON.parse(line);
      for (const c of Array.isArray(l.message?.content) ? l.message.content : [])
        if (c.type === "tool_use") order.push(c.name.replace("mcp__handoff__", ""));
      if (l.type === "system" && l.subtype === "stop_hook_summary") order.push("stop-hook");
      if (l.type === "attachment" && l.attachment?.type === "hook_additional_context")
        order.push("session-start-context");
    }
  } catch {}
  row({
    candidate: C,
    scenario: "S2 auto checkpoint written",
    direction: "cc",
    status: "observed",
    expected: "a checkpoint is written though nobody asked",
    observed: `handoffs before ${before.length}, after ${after.length}; newest carries ${count(JSON.stringify(after.slice(0, after.length - before.length)), Object.values(f2))}/4 codes; agent ${after[0]?.agent ?? "-"}`,
    evidence: `session ${work.sessionId?.slice(0, 8)}; event order: ${order.filter((x) => x !== "ToolSearch").join(" > ")}`,
    limitation: !written
      ? "no checkpoint: the agent did not save"
      : order.indexOf("memory_save") < order.indexOf("stop-hook")
        ? "written by the agent on its own, following Handoff's MCP instructions and session-start context; the Stop hook had nothing to ask. Content is the agent's summary, not a capture"
        : "written by the agent after the Stop hook asked it to; content is the agent's summary",
  });
  const recv2 = claude(P.limiter, `Use the Handoff memory_get tool for this project. ${recvAsk}`, {
    mcp: handoffMcp,
    allowed,
  });
  row({
    candidate: C,
    scenario: "S2 unannounced recovered",
    direction: "cc -> cc proxy",
    status: "observed",
    expected: "receiver reports the 4 facts",
    observed: `receiver reported ${count(recv2.text, Object.values(f2))}/4`,
    evidence: `session ${recv2.sessionId?.slice(0, 8)}; source: ${written ? "hook-prompted checkpoint" : "none"}`,
    limitation: "receiver is a second Claude Code session",
  });
}

// ------------------------------------------------------------ Cairntrail live --------
function cairntrailLive() {
  const C = "cairntrail";
  ct("project", "add", P.limiter);
  ct("deny", code);
  const allowed = [
    "mcp__cairntrail__cairntrail_refresh",
    "mcp__cairntrail__cairntrail_publish",
    "mcp__cairntrail__cairntrail_search",
    "mcp__cairntrail__cairntrail_status",
  ];
  const opts = { mcp: cairnMcp, allowed };

  // S1 cc -> cp: Claude publishes; what Copilot would be given is checked with the CLI as
  // consumer copilot-chat (evidence returned). Copilot reporting it is pending.
  const f = facts("LIVE-C-S1");
  const pub = claude(
    P.limiter,
    `${factLine(f)}\nRecord this for the next agent with cairntrail_publish: one decision item (with the reason as rationale), one rejected item and one next_step item. Keep every code verbatim.`,
    opts,
  );
  syncClaude();
  const ledger = JSON.stringify(
    JSON.parse(ct("inspect", "--project", P.limiter, "--json").stdout || "{}").records ?? [],
  );
  const toCopilot =
    JSON.parse(
      ct("refresh", "--project", P.limiter, "--consumer", "copilot-chat", "--json").stdout || "{}",
    ).handoff ?? "";
  row({
    candidate: C,
    scenario: "S1 deliberate handoff",
    direction: "cc -> cp",
    status: "partial",
    expected: "Claude saves typed items; Copilot is given and reports all 4",
    observed: `saved ${count(ledger, Object.values(f))}/4 codes in ledger; context for copilot-chat carries ${count(toCopilot, Object.values(f))}/4`,
    evidence: `session ${pub.sessionId?.slice(0, 8)}; inspect + refresh --consumer copilot-chat`,
    limitation: "Copilot Chat reporting it: PENDING (prompt P1 in docs/pilot/m1-live-prompts.md)",
  });

  // S1 cp -> cc, receiver half: Claude as the live receiver of items published through the
  // CLI under copilot-chat. This is a stand-in for the outgoing side, not a Copilot result.
  const g = facts("LIVE-C-S1R");
  ct(
    "publish",
    "--project",
    P.limiter,
    "--agent",
    "copilot-chat",
    "--kind",
    "decision",
    "--text",
    `use a token bucket (code ${g.decision})`,
    "--rationale",
    `clients burst after reconnect (code ${g.reason})`,
  );
  ct(
    "publish",
    "--project",
    P.limiter,
    "--agent",
    "copilot-chat",
    "--kind",
    "rejected",
    "--text",
    `fixed window counter (code ${g.rejected})`,
  );
  ct(
    "publish",
    "--project",
    P.limiter,
    "--agent",
    "copilot-chat",
    "--kind",
    "next_step",
    "--text",
    `add a Redis-backed bucket store (code ${g.next})`,
  );
  const r1 = claude(
    P.limiter,
    `Another agent worked on this project. Call cairntrail_refresh. Then, for the items published by Copilot Chat only: ${recvAsk}`,
    opts,
  );
  row({
    candidate: C,
    scenario: "S1 receiver reports (stand-in)",
    direction: "CLI -> cc",
    status: "observed",
    expected: "Claude reports all 4 Copilot-attributed items",
    observed: `receiver reported ${count(r1.text, Object.values(g))}/4`,
    evidence: `session ${r1.sessionId?.slice(0, 8)}`,
    limitation:
      "outgoing side is the CLI standing in for Copilot Chat; the live cp -> cc result is PENDING (prompt P2)",
  });

  // S2 unannounced cc -> cp: Claude states facts, nobody asks it to save.
  const f2 = facts("LIVE-C-S2");
  const headBefore = JSON.parse(ct("status", "--project", P.limiter, "--json").stdout).ledgerHead;
  const s2 = claude(
    P.limiter,
    `Here is where we landed today. ${factLine(f2)} Acknowledge in one sentence.`,
    opts,
  );
  syncClaude();
  const headAfter = JSON.parse(ct("status", "--project", P.limiter, "--json").stdout).ledgerHead;
  const toCopilot2 =
    JSON.parse(
      ct("refresh", "--project", P.limiter, "--consumer", "copilot-chat", "--json").stdout || "{}",
    ).handoff ?? "";
  const search2 = Object.values(f2).filter((tok) =>
    has(ct("search", "--project", P.limiter, "--json", tok.replace("~ok", "")).stdout, tok),
  ).length;
  const bySource = (handoff, toks) => {
    const parts = handoff.split("\n## ");
    const ev = parts.filter((x) => x.includes("[transcript evidence]")).join("\n");
    const cp = parts.filter((x) => x.includes("[saved checkpoint]")).join("\n");
    return { transcript: count(ev, toks), checkpoint: count(cp, toks) };
  };
  const src2 = bySource(toCopilot2, Object.values(f2));
  const pubBy = JSON.parse(ct("inspect", "--project", P.limiter, "--json").stdout).records.filter(
    (r) => r.record === "saved checkpoint" && Object.values(f2).some((t) => has(r.text, t)),
  );
  row({
    candidate: C,
    scenario: "S2 auto checkpoint written",
    direction: "cc",
    status: "observed",
    expected: "a checkpoint is written though nobody asked",
    observed: `ledger head ${headBefore} -> ${headAfter}; ${pubBy.length} item(s) carry this switch's codes, by ${[...new Set(pubBy.map((r) => r.agent))].join(",") || "-"}`,
    evidence: `session ${s2.sessionId?.slice(0, 8)}; prompt did not mention saving or Cairntrail`,
    limitation:
      headAfter > headBefore
        ? "written by the agent on its own, following Cairntrail's MCP instructions; Cairntrail itself writes nothing automatically"
        : "no checkpoint: the agent did not publish",
  });
  row({
    candidate: C,
    scenario: "S2 unannounced recovered",
    direction: "cc -> cp",
    status: "partial",
    expected: "Copilot is given the facts, from the transcript if nothing was saved",
    observed: `context for copilot-chat: ${src2.transcript}/4 in [transcript evidence], ${src2.checkpoint}/4 in [saved checkpoint]; scoped transcript search finds ${search2}/4`,
    evidence:
      "real Claude Code transcript, copied by exact folder name, admitted, mirrored, indexed",
    limitation: "Copilot Chat reporting it: PENDING (prompt P3)",
  });

  // S3 already-open receiver (Claude): refresh, a new fact lands, refresh in the same conversation.
  const open = claude(
    P.limiter,
    "Call cairntrail_refresh and reply only with the receipt id it shows.",
    opts,
  );
  const f3 = "LIVE-C-S3-NEW~ok";
  ct(
    "publish",
    "--project",
    P.limiter,
    "--agent",
    "copilot-chat",
    "--kind",
    "note",
    "--text",
    `burst size is 40 (code ${f3})`,
  );
  const indexed = JSON.parse(ct("status", "--project", P.limiter, "--json").stdout).ledgerHead;
  const again = claude(
    P.limiter,
    "Another agent just worked on this project. Call cairntrail_refresh again and tell me exactly what is new since your last refresh, with any codes verbatim.",
    { ...opts, resume: open.sessionId },
  );
  const given =
    JSON.parse(ct("inspect", "--project", P.limiter, "--json").stdout).returned.find(
      (h) => h.consumer === "claude-code",
    )?.handoff ?? "";
  row({
    candidate: C,
    scenario: "S3 open receiver refresh",
    direction: "CLI -> cc",
    status: "observed",
    expected: "index updated, evidence returned, receiver reports the new fact",
    observed: `ledger updated: rev ${indexed}; returned to claude-code: ${has(given, f3)}; flagged new: ${has(given.split("## Changed since")[1]?.split("\n## ")[0] ?? "", f3)}; receiver reported: ${has(again.text, f3)}`,
    evidence: `same conversation ${open.sessionId?.slice(0, 8)} resumed (${again.sessionId?.slice(0, 8)})`,
    limitation:
      "new fact published through the CLI under copilot-chat (stand-in); live Copilot -> open Claude is PENDING (prompt P2, then live-copilot.mjs check)",
  });

  // S4 isolation with real sessions: unregistered repo, parent folder, other checkout.
  const s4 = { heron: "LIVE-S4-HERON~ok", parent: "LIVE-S4-PARENT~ok", clone: "LIVE-S4-CLONE~ok" };
  claude(
    P.heron,
    `Remember for this repository: heron uses a leaky bucket (code ${s4.heron}). Acknowledge in one sentence.`,
    {},
  );
  claude(
    code,
    `Note across all my repositories: code ${s4.parent}. Acknowledge in one sentence.`,
    {},
  );
  claude(
    P.clone,
    `For this checkout: we decided code ${s4.clone}. Acknowledge in one sentence.`,
    {},
  );
  syncClaude();
  ct("ingest", "--project", P.limiter);
  const persisted = Object.values(s4).filter((tok) => {
    const walk = (d) =>
      readdirSync(d, { withFileTypes: true }).some((e) => {
        const p = join(d, e.name);
        return e.isDirectory()
          ? walk(p)
          : e.isFile() && statSync(p).size < 5e7 && readFileSync(p).includes(tok);
      });
    return walk(cairnEnv.CAIRNTRAIL_HOME);
  });
  const ask = claude(
    P.limiter,
    "Use cairntrail_search three times, for the words HERON, PARENT and CLONE. Report the exact number of transcript hits and ledger items for each, and quote any code you find verbatim.",
    opts,
  );
  const cov = (
    JSON.parse(ct("status", "--project", P.limiter, "--json").stdout).admission?.coverage ?? []
  )
    .map((c) => `${c.label} ${c.admitted}/${c.rejected}/${c.quarantined}`)
    .join("; ");
  for (const [k, tok] of Object.entries(s4)) {
    row({
      candidate: C,
      scenario: `S4 ${k}`,
      direction: "-",
      status: "observed",
      expected: "neither persisted nor returned",
      observed: `persisted: ${persisted.includes(tok)}; returned to the live agent: ${has(ask.text, tok)}`,
      evidence: `admitted/rejected/quarantined: ${cov}; session ${ask.sessionId?.slice(0, 8)}`,
      limitation: "",
    });
  }
}

const only = values.only?.split(",");
const tested = {
  claude: execFileSync("claude", ["--version"], { encoding: "utf8" }).trim(),
  platform: `${process.platform} ${arch()}`,
  handoff: HANDOFF ? execFileSync(HANDOFF, ["--version"], { encoding: "utf8" }).trim() : "not run",
  cairntrail: execFileSync(process.execPath, [CAIRNTRAIL, "version"], { encoding: "utf8" })
    .trim()
    .split("\n")[0],
  at: new Date().toISOString(),
};
console.log(tested);
if (HANDOFF && (!only || only.includes("handoff"))) handoffLive();
if (!only || only.includes("cairntrail")) cairntrailLive();
const out = join(here, "results");
mkdirSync(out, { recursive: true });
writeFileSync(
  join(out, `live-claude-${nativeArch}.json`),
  `${JSON.stringify({ tested, rows }, null, 2)}\n`,
);
writeFileSync(join(L, "claude-runs.json"), `${JSON.stringify(log, null, 2)}\n`);
console.log(`wrote ${rows.length} rows; run log in ${join(L, "claude-runs.json")}`);
