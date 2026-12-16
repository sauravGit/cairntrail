import { parseArgs } from "node:util";
import {
  ADAPTERS,
  AgentId,
  addDeniedRoot,
  canonicalPath,
  DEJA_VERSION,
  dataHome,
  describeContents,
  Engine,
  ItemKind,
  inspect,
  loadRegistry,
  type ProjectRecord,
  projectDirs,
  projectForPath,
  publishItem,
  purgeAll,
  purgeProject,
  refresh,
  registerProject,
  requireProject,
  runIngest,
  ScopeError,
  search,
  status,
  unregisterProject,
} from "@cairntrail/core";
import { runMcp } from "./mcp.js";
import { startMonitor } from "./monitor/server.js";
import { VERSION } from "./version.js";

const DELIVERY_TEXT = {
  match: "sha256 matches the delivery receipt",
  mismatch: "DOES NOT MATCH the delivery receipt",
  unverified: "unverified: no delivery receipt with a recorded hash was found for this handoff",
} as const;

const HELP = `cairntrail ${VERSION}: leave a trail for the next agent

Usage: cairntrail <command> [options]

Projects (explicit registration; a folder of projects is never a project)
  project add <root> [--name N]   register one project root
  project list [--json]           list registered projects
  project which [path] [--json]   the registered project containing path (default: cwd)
  project remove <root|id>        unregister (derived data is kept until purge)
  deny <dir>                      mark a container folder as never-a-project

Continuity (project = --project <path> or the current directory)
  refresh [--consumer ID]         re-read sources, acquire with a receipt, print the handoff
  publish --agent A --kind K --text T [--rationale R] [--command C --exit-code N]
          [--file F]... [--evidence E]... [--supersedes REV]
  search <query> [--json]         search this project only (no fallback to others)
  status [--json]                 coverage, freshness, ledger head, consumer revisions
  inspect [--consumer ID] [--json] what each agent saved or said, last refreshes, and the exact
                                  context each consumer was given (--consumer prints it in full)
  sources [--json]                where each adapter looks for transcripts

Delivery
  mcp --consumer claude-code|copilot-chat [--project P]   stdio MCP server, fixed to one project
  monitor [--port N]              loopback web monitor for this project

Data
  purge --project P --yes         delete all derived data for one project
  purge --all --yes               delete everything Cairntrail wrote (originals untouched)
  version                         print versions

Kinds: ${ItemKind.options.join(", ")}
Agents: ${AgentId.options.join(", ")}
`;

function out(s: string): void {
  process.stdout.write(`${s}\n`);
}

function projectFrom(p: string | undefined): ProjectRecord {
  return requireProject(p ?? process.cwd());
}

/**
 * A whole number written as digits only (an optional leading minus when negatives are allowed).
 * Number.parseInt would accept "1.9" and "2oops" as 1 and 2 and store a value the person did not
 * type, so anything else is rejected before the ledger or a receipt is written.
 */
export function wholeNumber(
  flag: string,
  raw: string,
  opts: { min?: number; max?: number } = {},
): number {
  const ok = (opts.min !== undefined && opts.min < 0 ? /^-?\d+$/ : /^\d+$/).test(raw);
  const n = Number(raw);
  if (
    !ok ||
    !Number.isSafeInteger(n) ||
    (opts.min !== undefined && n < opts.min) ||
    (opts.max !== undefined && n > opts.max)
  ) {
    const range =
      opts.min !== undefined && opts.max !== undefined
        ? ` between ${opts.min} and ${opts.max}`
        : opts.min !== undefined
          ? ` of at least ${opts.min}`
          : "";
    throw new Error(`--${flag} must be a whole number${range}; got "${raw}"`);
  }
  return n;
}

function freshnessDetail(f: { changedSinceIndex: number; newSinceIndex: number }): string {
  const parts = [];
  if (f.changedSinceIndex) parts.push(`${f.changedSinceIndex} changed`);
  if (f.newSinceIndex) parts.push(`${f.newSinceIndex} new`);
  return parts.join(", ") || "not indexed yet";
}

export async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    strict: true,
    options: {
      project: { type: "string" },
      name: { type: "string" },
      json: { type: "boolean" },
      consumer: { type: "string" },
      agent: { type: "string" },
      kind: { type: "string" },
      text: { type: "string" },
      rationale: { type: "string" },
      command: { type: "string" },
      "exit-code": { type: "string" },
      file: { type: "string", multiple: true },
      evidence: { type: "string", multiple: true },
      supersedes: { type: "string" },
      port: { type: "string" },
      all: { type: "boolean" },
      yes: { type: "boolean" },
      "skip-ingest": { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (!cmd || cmd === "help" || values.help) {
    out(HELP);
    return 0;
  }
  switch (cmd) {
    case "version":
      out(`cairntrail ${VERSION}\nengine deja-vu ${DEJA_VERSION} (pinned)\ndata ${dataHome()}`);
      return 0;
    case "project": {
      const [sub, arg] = positionals;
      if (sub === "add") {
        if (!arg) throw new Error("project add needs a root path");
        const p = registerProject(arg, values.name);
        out(values.json ? JSON.stringify(p) : `registered ${p.name} (${p.id}) at ${p.root}`);
        return 0;
      }
      if (sub === "list") {
        const reg = loadRegistry();
        if (values.json) out(JSON.stringify(reg, null, 2));
        else {
          for (const p of reg.projects) out(`${p.id}  ${p.name}  ${p.root}`);
          for (const d of reg.deniedRoots) out(`denied   ${d}`);
          if (!reg.projects.length) out("no registered projects");
        }
        return 0;
      }
      if (sub === "which") {
        const p = projectForPath(arg ?? process.cwd(), loadRegistry());
        if (values.json) out(JSON.stringify(p));
        else
          out(
            p
              ? `${p.name} ${p.root}`
              : `not inside a registered project: ${canonicalPath(arg ?? process.cwd())}`,
          );
        return p ? 0 : 3;
      }
      if (sub === "remove") {
        if (!arg) throw new Error("project remove needs a root or id");
        const p = unregisterProject(arg);
        out(
          `unregistered ${p.root}; derived data kept at ${projectDirs(p.id).root} (cairntrail purge --project ${p.id} --yes)`,
        );
        return 0;
      }
      throw new Error("usage: cairntrail project add|list|which|remove");
    }
    case "deny": {
      const [dir] = positionals;
      if (!dir) throw new Error("deny needs a directory");
      out(`denied ${addDeniedRoot(dir)}`);
      return 0;
    }
    case "sources": {
      const rows = ADAPTERS.map((a) => ({
        adapter: a.id,
        label: a.label,
        roots: a.defaultRoots(process.env),
      }));
      if (values.json) out(JSON.stringify(rows, null, 2));
      else for (const r of rows) out(`${r.adapter}\t${r.roots.join(", ") || "(no store found)"}`);
      return 0;
    }
    case "refresh": {
      const p = projectFrom(values.project);
      const r = refresh(p, values.consumer ?? "cli", {
        skipIngest: values["skip-ingest"] ?? false,
        actor: "cli",
      });
      out(
        values.json
          ? JSON.stringify({ receipt: r.receipt, handoff: r.handoff }, null, 2)
          : r.handoff,
      );
      return 0;
    }
    case "ingest": {
      const p = projectFrom(values.project);
      const r = runIngest(p);
      out(
        values.json
          ? JSON.stringify(r, null, 2)
          : r.coverage
              .map(
                (c) =>
                  `${c.label}: ${c.admitted} admitted, ${c.rejected} rejected, ${c.quarantined} quarantined`,
              )
              .join("\n"),
      );
      return 0;
    }
    case "publish": {
      const p = projectFrom(values.project);
      const agent = AgentId.parse(values.agent);
      const r = publishItem(p, agent, {
        kind: ItemKind.parse(values.kind),
        text: values.text ?? "",
        ...(values.rationale ? { rationale: values.rationale } : {}),
        ...(values.command ? { command: values.command } : {}),
        ...(values["exit-code"] !== undefined
          ? { exitCode: wholeNumber("exit-code", values["exit-code"], { min: -255 }) }
          : {}),
        ...(values.file ? { files: values.file } : {}),
        ...(values.evidence ? { evidence: values.evidence } : {}),
        ...(values.supersedes !== undefined
          ? { supersedes: wholeNumber("supersedes", values.supersedes, { min: 1 }) }
          : {}),
      });
      out(
        values.json
          ? JSON.stringify(r, null, 2)
          : `published rev ${r.publication.rev}; receipt ${r.receipt.id}`,
      );
      return 0;
    }
    case "search": {
      const p = projectFrom(values.project);
      const q = positionals.join(" ");
      if (!q) throw new Error("search needs a query");
      const r = search(p, q);
      if (values.json) out(JSON.stringify(r, null, 2));
      else {
        out(
          `${r.transcriptHits.length} transcript hit(s), ${r.ledgerHits.length} ledger item(s) in ${p.name}`,
        );
        for (const l of r.ledgerHits)
          out(`  ledger rev ${l.item.rev} [${l.item.kind}, ${l.state}] ${l.item.text}`);
        for (const h of r.transcriptHits)
          out(`  ${h.harness} ${h.sessionId.slice(0, 8)} ${h.updated}  ${h.snippets[0] ?? ""}`);
      }
      return r.transcriptHits.length + r.ledgerHits.length > 0 ? 0 : 1;
    }
    case "status": {
      const p = projectFrom(values.project);
      const s = status(p);
      if (values.json) out(JSON.stringify(s, null, 2));
      else {
        out(`${p.name}  ${p.root}`);
        out(
          `index: ${s.freshness.indexedAt ?? "never"}${s.freshness.stale ? ` (stale: ${freshnessDetail(s.freshness)})` : ""}`,
        );
        out(
          `ledger head: rev ${s.ledgerHead}${s.ledgerChainBrokenAt ? ` HASH CHAIN BROKEN at ${s.ledgerChainBrokenAt}` : ""}`,
        );
        if (s.ledgerUnreadableLine)
          out(
            `ledger fault: line ${s.ledgerUnreadableLine} is unreadable (not a hash mismatch); publishing is refused until it is repaired`,
          );
        for (const c of s.admission?.coverage ?? [])
          out(
            `  ${c.label}: ${c.admitted} admitted, ${c.rejected} rejected, ${c.quarantined} quarantined, ${c.warnings} warning(s)`,
          );
        for (const c of Object.values(s.consumers))
          out(`  consumer ${c.consumer}: acquired rev ${c.acquiredRev} at ${c.acquiredAt}`);
      }
      return 0;
    }
    case "inspect": {
      const p = projectFrom(values.project);
      const i = inspect(p);
      if (values.json) {
        out(JSON.stringify(i, null, 2));
        return 0;
      }
      out(`Active project: ${p.name}  ${p.root}  (id ${p.id})`);
      out(
        `Ledger head: rev ${i.ledgerHead}   Index: ${i.freshness.indexedAt ?? "never"}${i.freshness.stale ? ` (stale: ${freshnessDetail(i.freshness)})` : ""}`,
      );
      out("");
      out("Records (oldest first)");
      if (!i.records.length) out("  none yet");
      for (const r of i.records)
        out(
          `  ${r.at.slice(0, 19).replace("T", " ")}  ${r.record.padEnd(19)}  ${r.agent.padEnd(12)}  ${r.ref.padEnd(22)}  ${r.state.padEnd(10)}  ${r.text.slice(0, 160)}`,
        );
      out("");
      out("Last refresh per consumer (what each was given)");
      if (!i.returned.length) out("  no consumer has refreshed yet");
      for (const h of i.returned) {
        const kinds = describeContents(h);
        out(
          `  ${h.consumer.padEnd(12)}  at ${h.returnedAt.slice(0, 19).replace("T", " ")}  rev ${h.receipt.fromRev} -> ${h.receipt.toRev}  receipt ${h.receipt.id}  contained: ${kinds.join(" + ") || "nothing"}  (${h.handoff.length} chars)`,
        );
      }
      if (values.consumer) {
        const h = i.returned.find((x) => x.consumer === values.consumer);
        out("");
        out(
          h
            ? `---- exact context returned to ${h.consumer} at ${h.returnedAt} (${DELIVERY_TEXT[h.delivery]}) ----\n${h.handoff}\n---- end ----`
            : `${values.consumer} has not refreshed this project yet.`,
        );
      }
      out("");
      out(
        "Returned is not the same as used: whether the agent acted on it shows only in its reply.",
      );
      return 0;
    }
    case "mcp": {
      const consumer = AgentId.parse(values.consumer);
      await runMcp({ projectRoot: values.project ?? process.cwd(), consumer });
      return -1;
    }
    case "monitor": {
      const p = projectFrom(values.project);
      const m = await startMonitor({
        project: p,
        port:
          values.port !== undefined ? wholeNumber("port", values.port, { min: 0, max: 65535 }) : 0,
      });
      out(`Cairntrail monitor for ${p.name}: ${m.url}\nLoopback only. Ctrl+C to stop.`);
      return -1;
    }
    case "purge": {
      if (!values.yes) throw new Error("purge deletes derived data; re-run with --yes");
      if (values.all) out(`deleted ${purgeAll()}`);
      else {
        const reg = loadRegistry();
        const target = values.project ?? "";
        const p = reg.projects.find(
          (x) => x.id === target || x.root === canonicalPath(target || "."),
        );
        const id = p?.id ?? target;
        if (!/^[a-f0-9]{16}$/.test(id))
          throw new Error("purge --project needs a registered root or a project id");
        out(`deleted ${purgeProject(id)}`);
      }
      return 0;
    }
    case "doctor": {
      const p = projectFrom(values.project);
      const e = new Engine(projectDirs(p.id));
      e.assertPinned();
      out(`engine ok: deja-vu ${e.version()} at ${e.bin}`);
      return 0;
    }
    default:
      throw new Error(`unknown command ${cmd}; see cairntrail help`);
  }
}

const isMain = process.argv[1] && /cairntrail(\.mjs)?$|main\.(t|j)s$/.test(process.argv[1]);
if (isMain) {
  main(process.argv.slice(2)).then(
    (code) => {
      if (code >= 0) process.exitCode = code;
    },
    (e: unknown) => {
      const err = e as Error;
      process.stderr.write(
        `cairntrail: ${err instanceof ScopeError ? err.message : err.message}\n`,
      );
      process.exitCode = err instanceof ScopeError ? 3 : 2;
    },
  );
}
