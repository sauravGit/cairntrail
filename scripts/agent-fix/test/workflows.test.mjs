import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { loadConfig } from "../config.mjs";

const dir = ".github/workflows";
const files = readdirSync(dir).filter((f) => f.startsWith("agent-fix") && f.endsWith(".yml"));
const text = Object.fromEntries(files.map((f) => [f, readFileSync(join(dir, f), "utf8")]));
const wf = Object.fromEntries(files.map((f) => [f, parse(text[f])]));
const config = loadConfig();

const steps = (job) => job.steps ?? [];

describe("agent-fix workflows", () => {
  it("has the entry and round workflows", () => {
    expect(files.sort()).toEqual(["agent-fix-round.yml", "agent-fix.yml"]);
  });

  it("pins every third-party action by full commit SHA", () => {
    for (const f of files) {
      for (const job of Object.values(wf[f].jobs)) {
        for (const s of steps(job)) {
          if (!s.uses) continue;
          expect(s.uses, `${f}: ${s.uses}`).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
        }
      }
    }
  });

  it("denies all permissions at workflow level and grants per job", () => {
    for (const f of files) expect(wf[f].permissions).toEqual({});
    for (const f of files)
      for (const [name, job] of Object.entries(wf[f].jobs))
        if (!job.uses) expect(job.permissions, `${f}:${name}`).toBeDefined();
  });

  it("never triggers on pull requests or fork events", () => {
    const on = wf["agent-fix.yml"].on;
    expect(Object.keys(on)).toEqual(["issues"]);
    for (const f of files)
      expect(Object.keys(wf[f].on)).not.toEqual(
        expect.arrayContaining([
          "pull_request",
          "pull_request_target",
          "workflow_run",
          "issue_comment",
        ]),
      );
    expect(Object.keys(wf["agent-fix-round.yml"].on)).toEqual(["workflow_call"]);
  });

  it("keeps the trigger label in step with the config", () => {
    const entry = wf["agent-fix.yml"];
    expect(entry.jobs.gate.if).toContain(`'${config.trigger_label}'`);
    expect(entry.concurrency.group).toContain(`'${config.trigger_label}'`);
    expect(entry.concurrency["cancel-in-progress"]).toBe(true);
  });

  it("calls the round workflow exactly max_rounds times, in order", () => {
    const rounds = Object.entries(wf["agent-fix.yml"].jobs).filter(
      ([, j]) => j.uses === "./.github/workflows/agent-fix-round.yml",
    );
    expect(rounds).toHaveLength(config.limits.max_rounds);
    rounds.forEach(([, j], i) => {
      expect(j.with.round).toBe(i + 1);
      expect(j.with.prev_round).toBe(i);
    });
  });

  it("gives each agent job exactly one model key and no other secret", () => {
    const round = text["agent-fix-round.yml"];
    const jobs = wf["agent-fix-round.yml"].jobs;
    const secretsIn = (job) =>
      [...JSON.stringify(job).matchAll(/secrets\.([A-Z_]+)/g)]
        .map((m) => m[1])
        .filter((n) => n !== "GITHUB_TOKEN");
    expect(new Set(secretsIn(jobs.fixer))).toEqual(new Set(["ANTHROPIC_API_KEY"]));
    expect(new Set(secretsIn(jobs.reviewer))).toEqual(new Set(["GEMINI_API_KEY"]));
    for (const name of ["verify", "decide"]) expect(secretsIn(jobs[name])).toEqual([]);
    expect(round).not.toMatch(/ANTHROPIC_API_KEY[\s\S]{0,40}GEMINI_API_KEY[\s\S]{0,0}$/);
  });

  it("limits the fixer and verify jobs to read access", () => {
    const jobs = wf["agent-fix-round.yml"].jobs;
    for (const name of ["fixer", "verify", "reviewer", "decide"])
      expect(jobs[name].permissions).toEqual({ contents: "read" });
  });

  it("holds the publisher token only in the publish job", () => {
    const entry = wf["agent-fix.yml"].jobs;
    for (const [name, job] of Object.entries(entry))
      if (name !== "publish")
        expect(JSON.stringify(job)).not.toContain("AGENT_FIX_APP_PRIVATE_KEY");
    expect(entry.publish.permissions).toEqual({ contents: "read" });
  });

  it("never puts issue text or model output in a workflow expression that reaches a shell", () => {
    const bad =
      /\$\{\{\s*(github\.event\.(issue|comment|pull_request)\.(title|body)|steps\.[\w-]+\.outputs\.(summary|prompt_text))/;
    for (const f of files)
      for (const job of Object.values(wf[f].jobs))
        for (const s of steps(job)) if (s.run) expect(s.run, f).not.toMatch(bad);
  });

  it("uses the configured model ids", () => {
    const round = text["agent-fix-round.yml"];
    expect(round).toContain("steps.prep.outputs.fixer_model");
    expect(round).toContain("steps.prep.outputs.reviewer_model");
    expect(round).not.toContain(config.models.fixer.id);
    expect(round).not.toContain(config.models.reviewer.id);
  });

  it("restricts Reviewer tools to read-only and pins the Gemini CLI version", () => {
    const reviewer = steps(wf["agent-fix-round.yml"].jobs.reviewer).find((s) =>
      s.uses?.startsWith("google-github-actions/run-gemini-cli"),
    );
    const settings = JSON.parse(reviewer.with.settings);
    expect(settings.tools.core).toEqual([
      "read_file",
      "read_many_files",
      "glob",
      "grep_search",
      "list_directory",
    ]);
    expect(reviewer.with.gemini_cli_version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("does not persist checkout credentials", () => {
    for (const f of files)
      for (const job of Object.values(wf[f].jobs))
        for (const s of steps(job))
          if (s.uses?.startsWith("actions/checkout"))
            expect(s.with["persist-credentials"], f).toBe(false);
  });
});
