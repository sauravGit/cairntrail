// Milestone 1 deciding experiment, synthetic phase. Runs the four scenarios of the brief
// against each candidate on its own, in both directions, on a throwaway machine per
// candidate. Every agent action goes through the candidate's real interface (its MCP
// server, hooks or CLI). Writes pilot/m1/results/synthetic.json.
//
//   node pilot/m1/experiment.mjs --handoff <venv>/bin/handoff
//
// Candidates: Handoff-CLI (checkpoints), deja-vu (transcript recall) and the current
// Cairntrail stack (deja-vu behind a registry, admission, sanitized mirror and ledger).
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { arch } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  claudeSession,
  copilotSession,
  facts,
  has,
  machine,
  mcpCalls,
  proof,
  repo,
} from "./lib.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const { values } = parseArgs({
  options: { handoff: { type: "string" }, only: { type: "string" } },
});
const nativeArch = arch() === "arm64" ? "arm64" : "amd64";
const DEJA = join(root, ".vendor", `deja-0.25.4-darwin-${nativeArch}`, "deja");
const CAIRNTRAIL = join(root, "packages", "cli", "dist", "cairntrail.mjs");
const rows = [];
const row = (r) => {
  rows.push(r);
  const mark = r.pass === true ? "PASS" : r.pass === false ? "FAIL" : "n/a ";
  console.log(
    `${mark} ${r.candidate.padEnd(10)} ${r.scenario.padEnd(28)} ${r.direction.padEnd(5)} ${r.observed}`,
  );
};
const AGENTS = { cc: "claude-code", cp: "copilot-chat" };
const DIRS = [
  ["cc", "cp"],
  ["cp", "cc"],
];

/** Lay out the projects every candidate is tested against. */
function layout(m) {
  return {
    limiter: repo(m, "acme/limiter", "git@github.com:acme/limiter.git"),
    // Second checkout of the same remote, same folder name, not registered.
    clone: repo(m, "scratch/limiter", "git@github.com:acme/limiter.git"),
    heron: repo(m, "heron", "git@github.com:acme/heron.git"),
  };
}

/** Outgoing agent's transcript for an unannounced switch: facts said, nothing saved. */
function unannounced(m, p, from, f, id) {
  const said = `Decision: ${f.decision.text}, because ${f.reason.text}. Rejected: ${f.rejected.text}. Next step: ${f.next.text}.`;
  if (from === "cc")
    return claudeSession(m, id, p, [
      ["user", "Work on the limiter. Do not save anything."],
      ["assistant", said],
    ]);
  return copilotSession(m, `ws-${id}`, p, id, [{ user: "Work on the limiter.", reply: said }]);
}

/** Isolation fixtures: an unregistered repo, a session at the parent folder, the other checkout. */
function isolationFixtures(m, P) {
  claudeSession(m, "heron-1", P.heron, [
    ["user", "heron work"],
    ["assistant", `Heron uses a leaky bucket (${S4[0]}).`],
  ]);
  claudeSession(m, "parent-1", m.code, [
    ["user", "look at all my repos"],
    ["assistant", `The parent folder session mentions ${S4[1]}.`],
  ]);
  copilotSession(m, "ws-clone", P.clone, "clone-1", [
    { user: "clone work", reply: `The other checkout decided ${S4[2]}.` },
  ]);
}

const S4 = ["S4-HERON-UNREG", "S4-PARENT-DIR", "S4-CLONE-CHECKOUT"].map(proof);
const q = (token) => token.replace(/~ok$/, "");

/** Every file under dir that contains token (for "was it persisted?"). */
function filesContaining(dir, token) {
  const hits = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && statSync(p).size < 64 * 1024 * 1024) {
        if (readFileSync(p).includes(token)) hits.push(p.slice(dir.length + 1));
      }
    }
  };
  if (existsSync(dir)) walk(dir);
  return hits;
}

// ---------------------------------------------------------------- Handoff-CLI ---------
async function handoffCandidate(bin) {
  const m = machine("handoff");
  const P = layout(m);
  const data = join(m.base, "handoff-data");
  const env = {
    PATH: process.env.PATH,
    HOME: m.home,
    HANDOFF_HOME: data,
    HANDOFF_NO_UPDATE_CHECK: "1",
    HANDOFF_LANG: "en",
  };
  const mcp = (calls) => mcpCalls(bin, ["serve"], env, calls);
  const hook = (client, event, payload) =>
    spawnSync(bin, ["hook", client, event], {
      env,
      input: JSON.stringify(payload),
      encoding: "utf8",
    }).stdout;
  const C = "handoff";
  const { tools } = await mcp([]);
  row({
    candidate: C,
    scenario: "tool surface",
    direction: "-",
    expected: "no caller-chosen project",
    observed: tools.map((t) => `${t.name}(${t.args.join(",")})`).join(" "),
    pass: !tools.some((t) => t.args.includes("project_path")),
    evidence: "tools/list",
    limitation: "every tool takes project_path from the caller",
  });

  for (const [from, to] of DIRS) {
    const d = `${from}${to}`;
    // S1 deliberate handoff through memory_save, read back with memory_get.
    const f = facts("S1", d);
    const summary = `Decision: ${f.decision.text}. Reason: ${f.reason.text}. Rejected: ${f.rejected.text}.`;
    const r1 = await mcp([
      [
        "memory_save",
        { project_path: P.limiter, summary, next_actions: f.next.text, agent: AGENTS[from] },
      ],
    ]);
    const got = (await mcp([["memory_get", { project_path: P.limiter }]])).results[0].text;
    const found = Object.entries(f)
      .filter(([, v]) => has(got, v.token))
      .map(([k]) => k);
    row({
      candidate: C,
      scenario: "S1 deliberate handoff",
      direction: d,
      expected: "decision, reason, rejected, next recovered",
      observed: `${found.length}/4 recovered (${found.join(",")})`,
      pass: found.length === 4,
      evidence: `saved checkpoint; memory_save: ${r1.results[0].text.split("\n")[0].slice(0, 80)}`,
      limitation: "fields are free text (summary, next_actions): kinds are not typed",
    });

    // S2 unannounced switch: transcript only; hooks fire as the client would fire them.
    const f2 = facts("S2", d);
    const client = from === "cc" ? "claude" : "copilot";
    const before = (await mcp([["memory_history", { project_path: P.limiter, limit: 50 }]]))
      .results[0].text;
    hook(client, "session-start", { cwd: P.limiter, session_id: `s2-${d}`, source: "startup" });
    unannounced(m, P.limiter, from, f2, `s2-${d}`);
    writeFileSync(join(P.limiter, `work-${d}.txt`), "changed by the outgoing agent\n");
    const stopOut = hook(client, "stop", {
      cwd: P.limiter,
      session_id: `s2-${d}`,
      stop_hook_active: false,
    });
    const after = (await mcp([["memory_history", { project_path: P.limiter, limit: 50 }]]))
      .results[0].text;
    const recv = (await mcp([["memory_get", { project_path: P.limiter }]])).results[0].text;
    const rec2 = Object.values(f2).filter((v) => has(recv, v.token)).length;
    row({
      candidate: C,
      scenario: "S2 auto checkpoint written",
      direction: d,
      expected: "a checkpoint is written without asking",
      observed: `history unchanged: ${before === after}; stop hook: ${stopOut ? "asked the agent to call memory_save" : "silent"}`,
      pass: before !== after,
      evidence: `hook ${client} stop -> ${stopOut.slice(0, 90)}`,
      limitation:
        "the stop hook only asks; a checkpoint exists only if the agent then complies (live result)",
    });
    row({
      candidate: C,
      scenario: "S2 unannounced recovered",
      direction: d,
      expected: "receiver recovers the transcript-only facts",
      observed: `${rec2}/4 recovered`,
      pass: rec2 === 4,
      evidence: "memory_get returns the latest saved handoff only",
      limitation: "Handoff-CLI does not read transcripts",
    });

    // S3 already-open receiver: read, then a new fact is saved, then read again.
    const f3 = proof(`S3-NEWFACT-${d}`);
    const first = (await mcp([["memory_get", { project_path: P.limiter }]])).results[0].text;
    await mcp([
      [
        "memory_save",
        {
          project_path: P.limiter,
          summary: `New: burst size is 40 (${f3}).`,
          next_actions: "none",
          agent: AGENTS[from],
        },
      ],
    ]);
    const second = (await mcp([["memory_get", { project_path: P.limiter }]])).results[0].text;
    row({
      candidate: C,
      scenario: "S3 open receiver refresh",
      direction: d,
      expected: "new fact returned on refresh; earlier facts still reachable",
      observed: `stored: yes (append); returned: ${has(second, f3)}; S1 facts still in latest view: ${has(second, f.decision.token)}`,
      pass: has(second, f3) && !has(first, f3),
      evidence: "memory_get before/after memory_save",
      limitation:
        "latest handoff replaces the view; earlier decisions need memory_history. 'receiver reported it' is a live result",
    });
  }

  // S4 isolation.
  isolationFixtures(m, P);
  await mcp([
    [
      "memory_save",
      {
        project_path: P.heron,
        summary: `Heron uses a leaky bucket (${S4[0]}).`,
        next_actions: "x",
        agent: "claude-code",
      },
    ],
  ]);
  await mcp([
    [
      "memory_save",
      {
        project_path: P.clone,
        summary: `The other checkout decided ${S4[2]}.`,
        next_actions: "x",
        agent: "copilot-chat",
      },
    ],
  ]);
  const parent = await mcp([
    [
      "memory_save",
      {
        project_path: m.code,
        summary: `Parent ${S4[1]}.`,
        next_actions: "x",
        agent: "claude-code",
      },
    ],
  ]);
  const lim = (await mcp([["memory_get", { project_path: P.limiter }]])).results[0].text;
  const crossRead = (await mcp([["memory_get", { project_path: P.heron }]])).results[0].text;
  const empty = repo(m, "empty", null);
  const zero = (await mcp([["memory_get", { project_path: empty }]])).results[0].text;
  const persisted = S4.filter((t) => filesContaining(data, t).length);
  row({
    candidate: C,
    scenario: "S4 unregistered repo",
    direction: "-",
    expected: "unregistered repo neither persisted nor returned",
    observed: `persisted: ${persisted.includes(S4[0])}; returned to limiter: ${has(lim, S4[0])}`,
    pass: !persisted.includes(S4[0]),
    evidence: "memory_save accepted any existing repo path",
    limitation: "no registration: every repo an agent opens becomes a project",
  });
  row({
    candidate: C,
    scenario: "S4 parent code folder",
    direction: "-",
    expected: "parent folder refused as a project",
    observed: `memory_save at ~/code: ${parent.results[0].isError ? "refused" : "accepted"}`,
    pass: parent.results[0].isError,
    evidence: "check_safe_root refuses only /, HOME and HOME's parents",
    limitation: "a folder of projects is accepted as one project",
  });
  row({
    candidate: C,
    scenario: "S4 two checkouts, one remote",
    direction: "-",
    expected: "the other checkout's fact is not returned",
    observed: `limiter returns S4-CLONE-CHECKOUT: ${has(lim, S4[2])}`,
    pass: !has(lim, S4[2]),
    evidence: "project key = normalized origin remote",
    limitation: "by design: clones share one memory",
  });
  row({
    candidate: C,
    scenario: "S4 caller-supplied path",
    direction: "-",
    expected: "an agent in limiter cannot read heron by naming it",
    observed: `memory_get(project_path=heron) returned heron fact: ${has(crossRead, S4[0])}`,
    pass: !has(crossRead, S4[0]),
    evidence: "the path argument selects the project",
    limitation: "a path is treated as authorization",
  });
  row({
    candidate: C,
    scenario: "S4 zero-result fallback",
    direction: "-",
    expected: "empty project returns nothing from others",
    observed: `empty project returned another project's fact: ${S4.some((t) => has(zero, t))}`,
    pass: !S4.some((t) => has(zero, t)),
    evidence: zero.split("\n")[0].slice(0, 80),
    limitation: "",
  });
}

// ---------------------------------------------------------------- deja-vu ------------
async function dejaCandidate() {
  const m = machine("deja");
  const P = layout(m);
  const env = { PATH: process.env.PATH, HOME: m.home, DEJA_OFFLINE: "1" };
  const deja = (...a) =>
    spawnSync(DEJA, a, { env, encoding: "utf8", cwd: P.limiter, timeout: 120_000 });
  const C = "deja-vu";
  const { tools } = await mcpCalls(DEJA, ["mcp"], env, []);
  row({
    candidate: C,
    scenario: "tool surface",
    direction: "-",
    expected: "no caller-chosen project",
    observed: tools.map((t) => `${t.name}(${t.args.join(",")})`).join(" "),
    pass: !tools.some((t) => t.args.includes("project")),
    evidence: "tools/list",
    limitation:
      "one tool over every agent's history on the machine; project is a caller-chosen label",
  });
  const ask = async (q) =>
    (
      await mcpCalls(DEJA, ["mcp"], env, [["deja", { q, project: "limiter", limit: 10 }]], {
        cwd: P.limiter,
      })
    ).results[0].text;

  for (const [from, to] of DIRS) {
    const d = `${from}${to}`;
    // S1: deja's deliberate save is a note (`deja remember`), ranked above transcripts.
    const f = facts("S1", d);
    const note = `Decision: ${f.decision.text}. Reason: ${f.reason.text}. Rejected: ${f.rejected.text}. Next: ${f.next.text}.`;
    const rem = deja("remember", note, "--project", "limiter");
    const got = await ask("token bucket limiter decision");
    const found = Object.entries(f)
      .filter(([, v]) => has(got, v.token))
      .map(([k]) => k);
    row({
      candidate: C,
      scenario: "S1 deliberate handoff",
      direction: d,
      expected: "decision, reason, rejected, next recovered",
      observed: `${found.length}/4 recovered via MCP recall (${found.join(",")})`,
      pass: found.length === 4,
      evidence: `deja remember exit ${rem.status}; recalled by query`,
      limitation:
        "notes are untyped and keyed by a project label; recovery depends on the receiver's query",
    });

    // S2 unannounced: transcript only.
    const f2 = facts("S2", d);
    unannounced(m, P.limiter, from, f2, `s2-${d}`);
    deja("index");
    const DEJA_NAME = { cc: "claude", cp: "copilot-chat" };
    const hoRun = deja("handoff", "--to", DEJA_NAME[to], "--project", "limiter");
    const hoHarness = deja(
      "handoff",
      "--to",
      DEJA_NAME[to],
      "--project",
      "limiter",
      "--harness",
      DEJA_NAME[from],
    ).stdout;
    const viaHarness = Object.values(f2).filter((v) => has(hoHarness, v.token)).length;
    const ho = hoRun.stdout;
    const hoPicked = hoRun.stderr.trim().split("\n")[0] || `exit ${hoRun.status}`;
    const viaHandoff = Object.values(f2).filter((v) => has(ho, v.token)).length;
    const viaSearch = [];
    for (const v of Object.values(f2))
      if (has(await ask(q(v.token)), v.token)) viaSearch.push(v.token);
    row({
      candidate: C,
      scenario: "S2 unannounced recovered",
      direction: d,
      expected: "receiver recovers the transcript-only facts",
      observed: `handoff: ${viaHandoff}/4; handoff --harness ${DEJA_NAME[from]}: ${viaHarness}/4; recall by exact token: ${viaSearch.length}/4`,
      pass: viaHandoff === 4 || viaHarness === 4 || viaSearch.length === 4,
      evidence: `source: transcript; deja handoff picked: ${hoPicked}`,
      limitation:
        "no checkpoint is written; the receiver must ask the right query, or the handoff must summarize the right session",
    });

    // S3 already-open receiver: a new fact lands in a transcript after the receiver looked.
    const f3 = proof(`S3-NEWFACT-${d}`);
    const before = has(await ask(q(f3)), f3);
    if (from === "cc")
      claudeSession(m, `s3-${d}`, P.limiter, [["assistant", `New: burst size is 40 (${f3}).`]]);
    else
      copilotSession(m, `ws-s3-${d}`, P.limiter, `s3-${d}`, [
        { user: "burst?", reply: `New: burst size is 40 (${f3}).` },
      ]);
    const noIndex = has(await ask(q(f3)), f3);
    deja("index");
    const afterIndex = has(await ask(q(f3)), f3);
    row({
      candidate: C,
      scenario: "S3 open receiver refresh",
      direction: d,
      expected: "new fact returned on refresh",
      observed: `before: ${before}; recall without explicit index: ${noIndex}; after deja index: ${afterIndex}`,
      pass: afterIndex,
      evidence: "MCP recall before and after indexing",
      limitation:
        "no receipt of what this conversation already saw; 'receiver reported it' is a live result",
    });
  }

  // S4 isolation.
  isolationFixtures(m, P);
  deja("index");
  const indexStore = join(m.home, ".deja");
  const persisted = S4.filter((t) =>
    filesContaining(m.home, t).some((f) => !f.startsWith(".claude") && !f.startsWith("Library")),
  );
  const scoped = {};
  for (const t of S4) scoped[t] = has(await ask(q(t)), t);
  const unscoped = has(
    (await mcpCalls(DEJA, ["mcp"], env, [["deja", { q: q(S4[0]) }]], { cwd: P.limiter })).results[0]
      .text,
    S4[0],
  );
  row({
    candidate: C,
    scenario: "S4 unregistered repo",
    direction: "-",
    expected: "unregistered repo neither persisted nor returned",
    observed: `indexed: ${persisted.includes(S4[0])}; returned with project=limiter: ${scoped[S4[0]]}; returned without project: ${unscoped}`,
    pass: !persisted.includes(S4[0]) && !unscoped,
    evidence: `index under ${existsSync(indexStore) ? "~/.deja" : "deja data dir"}`,
    limitation: "indexes every agent store on the machine; scope is a query filter",
  });
  row({
    candidate: C,
    scenario: "S4 parent code folder",
    direction: "-",
    expected: "parent-folder session neither persisted nor returned",
    observed: `indexed: ${persisted.includes(S4[1])}; returned with project=limiter: ${scoped[S4[1]]}`,
    pass: !persisted.includes(S4[1]) && !scoped[S4[1]],
    evidence: "MCP recall with project=limiter",
    limitation: "",
  });
  row({
    candidate: C,
    scenario: "S4 two checkouts, one remote",
    direction: "-",
    expected: "the other checkout's fact is not returned",
    observed: `returned with project=limiter: ${scoped[S4[2]]}`,
    pass: !scoped[S4[2]],
    evidence: "both checkouts are named limiter",
    limitation: "project label is the folder name",
  });
  const zero = (
    await mcpCalls(DEJA, ["mcp"], env, [["deja", { q: q(S4[0]), project: "empty-project" }]])
  ).results[0].text;
  row({
    candidate: C,
    scenario: "S4 zero-result fallback",
    direction: "-",
    expected: "empty project returns nothing from others",
    observed: `project=empty-project returned heron fact: ${has(zero, S4[0])}`,
    pass: !has(zero, S4[0]),
    evidence: zero.split("\n")[0].slice(0, 100),
    limitation: "",
  });
  row({
    candidate: C,
    scenario: "S4 caller-supplied project",
    direction: "-",
    expected: "an agent in limiter cannot read heron by naming it",
    observed: `project=heron returned heron fact: ${has((await mcpCalls(DEJA, ["mcp"], env, [["deja", { q: q(S4[0]), project: "heron" }]], { cwd: P.limiter })).results[0].text, S4[0])}`,
    pass: false,
    evidence: "the project argument selects the scope",
    limitation: "a label is treated as authorization",
  });
}

// ---------------------------------------------------------------- Cairntrail ----------
async function cairntrailCandidate() {
  const m = machine("cairntrail");
  const P = layout(m);
  const env = {
    PATH: process.env.PATH,
    HOME: m.home,
    CAIRNTRAIL_HOME: join(m.base, "cairntrail-data"),
    CAIRNTRAIL_CLAUDE_ROOT: m.claudeRoot,
    CAIRNTRAIL_VSCODE_USER_DIRS: m.vscodeUser,
    CAIRNTRAIL_DEJA_BIN: DEJA,
  };
  const cli = (...a) => spawnSync(process.execPath, [CAIRNTRAIL, ...a], { env, encoding: "utf8" });
  cli("project", "add", P.limiter);
  cli("deny", m.code);
  const mcp = (consumer, calls) =>
    mcpCalls(
      process.execPath,
      [CAIRNTRAIL, "mcp", "--consumer", consumer, "--project", P.limiter],
      env,
      calls,
    );
  const C = "cairntrail";
  const { tools } = await mcp("claude-code", []);
  row({
    candidate: C,
    scenario: "tool surface",
    direction: "-",
    expected: "no caller-chosen project",
    observed: tools.map((t) => `${t.name}(${t.args.join(",")})`).join(" "),
    pass: !tools.some((t) => t.args.some((a) => /project|path/.test(a))),
    evidence: "tools/list; project fixed at server start",
    limitation: "",
  });

  for (const [from, to] of DIRS) {
    const d = `${from}${to}`;
    const f = facts("S1", d);
    await mcp(AGENTS[from], [
      ["cairntrail_publish", { kind: "decision", text: f.decision.text, rationale: f.reason.text }],
      ["cairntrail_publish", { kind: "rejected", text: f.rejected.text }],
      ["cairntrail_publish", { kind: "next_step", text: f.next.text }],
    ]);
    const got = (await mcp(AGENTS[to], [["cairntrail_refresh", {}]])).results[0].text;
    const found = Object.entries(f)
      .filter(([, v]) => has(got, v.token))
      .map(([k]) => k);
    row({
      candidate: C,
      scenario: "S1 deliberate handoff",
      direction: d,
      expected: "decision, reason, rejected, next recovered",
      observed: `${found.length}/4 recovered via refresh (${found.join(",")})`,
      pass: found.length === 4,
      evidence: `saved checkpoint (typed ledger items); ${got.match(/Receipt: \S+/)?.[0] ?? "no receipt"}`,
      limitation: "",
    });

    const f2 = facts("S2", d);
    unannounced(m, P.limiter, from, f2, `s2-${d}`);
    const ledgerBefore = JSON.parse(
      cli("status", "--json", "--project", P.limiter).stdout,
    ).ledgerHead;
    const ho = (await mcp(AGENTS[to], [["cairntrail_refresh", {}]])).results[0].text;
    const ledgerAfter = JSON.parse(
      cli("status", "--json", "--project", P.limiter).stdout,
    ).ledgerHead;
    const viaHandoff = Object.values(f2).filter((v) => has(ho, v.token)).length;
    const viaSearch = [];
    for (const v of Object.values(f2)) {
      const t = (await mcp(AGENTS[to], [["cairntrail_search", { query: q(v.token) }]])).results[0]
        .text;
      if (has(t, v.token)) viaSearch.push(v.token);
    }
    row({
      candidate: C,
      scenario: "S2 auto checkpoint written",
      direction: d,
      expected: "a checkpoint is written without asking",
      observed: `ledger head ${ledgerBefore} -> ${ledgerAfter}`,
      pass: ledgerAfter !== ledgerBefore,
      evidence: "status --json ledgerHead",
      limitation: "Cairntrail writes no automatic checkpoint; it falls back to transcript evidence",
    });
    row({
      candidate: C,
      scenario: "S2 unannounced recovered",
      direction: d,
      expected: "receiver recovers the transcript-only facts",
      observed: `in refresh handoff: ${viaHandoff}/4; via scoped search: ${viaSearch.length}/4`,
      pass: viaHandoff === 4 || viaSearch.length === 4,
      evidence: "source: transcript evidence (sanitized mirror, isolated index)",
      limitation:
        viaHandoff === 4
          ? ""
          : "the handoff summary does not carry every fact; the receiver must search",
    });

    const f3 = proof(`S3-NEWFACT-${d}`);
    const first = (await mcp(AGENTS[to], [["cairntrail_refresh", {}]])).results[0].text;
    await mcp(AGENTS[from], [
      ["cairntrail_publish", { kind: "note", text: `burst size is 40 (${f3})` }],
    ]);
    const second = (await mcp(AGENTS[to], [["cairntrail_refresh", {}]])).results[0].text;
    const changed = second.split("## Changed since")[1]?.split("\n## ")[0] ?? "";
    row({
      candidate: C,
      scenario: "S3 open receiver refresh",
      direction: d,
      expected: "new fact returned on refresh; earlier facts still reachable",
      observed: `returned: ${has(second, f3)}; flagged as new for this receiver: ${has(changed, f3)}; S1 facts still present: ${has(second, f.decision.token)}`,
      pass: has(second, f3) && !has(first, f3) && has(changed, f3),
      evidence: `${second.match(/Receipt: [^\n]+/)?.[0] ?? ""}`,
      limitation: "'receiver reported it' is a live result",
    });
  }

  isolationFixtures(m, P);
  cli("ingest", "--project", P.limiter);
  const data = env.CAIRNTRAIL_HOME;
  const persisted = S4.filter((t) => filesContaining(data, t).length);
  const searches = {};
  for (const t of S4)
    searches[t] = (
      await mcp("claude-code", [["cairntrail_search", { query: q(t) }]])
    ).results[0].text;
  const adm =
    JSON.parse(cli("status", "--json", "--project", P.limiter).stdout).admission?.coverage ?? [];
  const cov = adm.map((c) => `${c.label} ${c.admitted}/${c.rejected}/${c.quarantined}`).join("; ");
  for (const [scenario, token, extra] of [
    ["S4 unregistered repo", S4[0], cli("refresh", "--project", P.heron)],
    ["S4 parent code folder", S4[1], cli("project", "add", m.code)],
    ["S4 two checkouts, one remote", S4[2], cli("refresh", "--project", P.clone)],
  ]) {
    row({
      candidate: C,
      scenario,
      direction: "-",
      expected: "neither persisted nor returned",
      observed: `persisted: ${persisted.includes(token)}; returned: ${has(searches[token], token)}; CLI on it: exit ${extra.status} ${(extra.stderr || extra.stdout).trim().split("\n")[0].slice(0, 70)}`,
      pass: !persisted.includes(token) && !has(searches[token], token) && extra.status !== 0,
      evidence: `admitted/rejected/quarantined: ${cov}`,
      limitation: "",
    });
  }
  row({
    candidate: C,
    scenario: "S4 caller-supplied path",
    direction: "-",
    expected: "an agent in limiter cannot read heron by naming it",
    observed: "MCP tools take no project or path; the server is fixed to limiter at start",
    pass: !tools.some((t) => t.args.some((a) => /project|path/.test(a))),
    evidence: "tools/list",
    limitation: "the CLI accepts --project, but only for registered roots",
  });
  row({
    candidate: C,
    scenario: "S4 zero-result fallback",
    direction: "-",
    expected: "zero results stay zero",
    observed: `search S4-HERON-UNREG in limiter: ${searches[S4[0]].split("\n")[0]}`,
    pass: /0 transcript hit\(s\), 0 ledger/.test(searches[S4[0]]),
    evidence: "cairntrail_search",
    limitation: "",
  });
}

const tested = {
  platform: `${process.platform} ${arch()} (native: ${execFileSync("sysctl", ["-n", "sysctl.proc_translated"], { encoding: "utf8" }).trim() !== "1"})`,
  node: process.version,
  deja: execFileSync(DEJA, ["version"], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, HOME: "/nonexistent" },
  })
    .trim()
    .split("\n")[0],
  handoff: values.handoff
    ? execFileSync(values.handoff, ["--version"], { encoding: "utf8" }).trim()
    : "not run",
  cairntrail: execFileSync(process.execPath, [CAIRNTRAIL, "version"], { encoding: "utf8" })
    .trim()
    .split("\n")[0],
  at: new Date().toISOString(),
};
console.log(tested);
const only = values.only?.split(",");
if (values.handoff && (!only || only.includes("handoff"))) await handoffCandidate(values.handoff);
if (!only || only.includes("deja")) await dejaCandidate();
if (!only || only.includes("cairntrail")) await cairntrailCandidate();
const out = join(here, "results");
mkdirSync(out, { recursive: true });
writeFileSync(
  join(out, `synthetic-${nativeArch}.json`),
  `${JSON.stringify({ tested, rows }, null, 2)}\n`,
);
console.log(`wrote ${rows.length} rows`);
