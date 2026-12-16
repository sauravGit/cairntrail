import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyClaudeSetup,
  ensureLauncher,
  launcherPath,
  launcherText,
  mergeMcp,
  planClaudeSetup,
  skillSource,
  supportDir,
} from "../src/setup.js";

const tmp = () => mkdtempSync(join(tmpdir(), "ct-setup-"));

describe("mergeMcp", () => {
  it("creates the file content when there is none", () => {
    const doc = JSON.parse(mergeMcp(null, "/x/cairntrail", "/p"));
    expect(doc.mcpServers.cairntrail).toEqual({
      type: "stdio",
      command: "/x/cairntrail",
      args: ["mcp", "--consumer", "claude-code", "--project", "/p"],
      env: {},
    });
  });
  it("keeps other servers and unrelated keys", () => {
    const before = JSON.stringify({ keep: 1, mcpServers: { other: { command: "o" } } });
    const doc = JSON.parse(mergeMcp(before, "/c", "/p"));
    expect(doc.keep).toBe(1);
    expect(doc.mcpServers.other).toEqual({ command: "o" });
    expect(doc.mcpServers.cairntrail.command).toBe("/c");
  });
  it("refuses a file it cannot parse, instead of overwriting it", () => {
    expect(() => mergeMcp("{ nope", "/c", "/p")).toThrow(/not valid JSON/);
    expect(() => mergeMcp("[]", "/c", "/p")).toThrow(/not a JSON object/);
    expect(() => mergeMcp('{"mcpServers": 3}', "/c", "/p")).toThrow(/mcpServers/);
  });
  it("is idempotent", () => {
    const once = mergeMcp(null, "/c", "/p");
    expect(mergeMcp(once, "/c", "/p")).toBe(once);
  });
});

describe("supportDir", () => {
  it("follows CAIRNTRAIL_HOME so a test never writes into a real home", () => {
    const old = process.env.CAIRNTRAIL_HOME;
    process.env.CAIRNTRAIL_HOME = "/somewhere/else";
    try {
      expect(supportDir()).toBe("/somewhere/else");
      expect(launcherPath()).toBe("/somewhere/else/bin/cairntrail");
    } finally {
      if (old === undefined) {
        delete process.env.CAIRNTRAIL_HOME;
      } else {
        process.env.CAIRNTRAIL_HOME = old;
      }
    }
  });
});

describe("launcher", () => {
  it("uses Node from PATH when new enough, else VS Code's runtime, and quotes paths", () => {
    const t = launcherText("/ext dir/it's", "/Apps/Code Helper");
    expect(t.startsWith("#!/bin/sh")).toBe(true);
    expect(t).toContain("CLI='/ext dir/it'\\''s/bundled/cli/cairntrail.mjs'");
    expect(t).toContain("CAIRNTRAIL_DEJA_BIN='/ext dir/it'\\''s/bundled/vendor/deja'");
    expect(t).toContain('exec node "$CLI" "$@"');
    expect(t).toContain('ELECTRON_RUN_AS_NODE=1 exec \'/Apps/Code Helper\' "$CLI" "$@"');
  });
  it("is rewritten when the extension moves, and is executable", () => {
    const home = tmp();
    ensureLauncher("/ext/0.3.1", "/code", home);
    expect(readFileSync(launcherPath(home), "utf8")).toContain("/ext/0.3.1/");
    ensureLauncher("/ext/0.3.2", "/code", home);
    expect(readFileSync(launcherPath(home), "utf8")).toContain("/ext/0.3.2/");
    expect(statSync(launcherPath(home)).mode & 0o111).toBe(0o111);
  });
});

describe("Claude Code setup", () => {
  function ext(): string {
    const e = tmp();
    mkdirSync(join(skillSource(e), ".."), { recursive: true });
    writeFileSync(skillSource(e), "SKILL TEXT");
    return e;
  }

  it("backs up an existing .mcp.json before changing it, and keeps other servers", () => {
    const root = tmp();
    const backups = join(tmp(), "backups");
    const original = '{"mcpServers":{"other":{"command":"o"}}}\n';
    writeFileSync(join(root, ".mcp.json"), original);
    const plan = planClaudeSetup({ root, command: "/launch", extensionPath: ext() });
    expect(plan.mcpChanges).toBe(true);
    const done = applyClaudeSetup(plan, backups);
    expect(done.backedUp).toHaveLength(1);
    expect(readFileSync(done.backedUp[0] as string, "utf8")).toBe(original);
    const after = JSON.parse(readFileSync(join(root, ".mcp.json"), "utf8"));
    expect(after.mcpServers.other).toEqual({ command: "o" });
    expect(after.mcpServers.cairntrail.command).toBe("/launch");
    expect(readFileSync(plan.skillPath, "utf8")).toBe("SKILL TEXT");
  });

  it("writes nothing but the plan until applied, and changes nothing when already set up", () => {
    const root = tmp();
    const e = ext();
    const plan = planClaudeSetup({ root, command: "/launch", extensionPath: e });
    expect(existsSync(join(root, ".mcp.json"))).toBe(false);
    applyClaudeSetup(plan, join(tmp(), "b"));
    const again = planClaudeSetup({ root, command: "/launch", extensionPath: e });
    expect(again.mcpChanges).toBe(false);
    const done = applyClaudeSetup(again, join(tmp(), "b"));
    expect(done.wrote).toEqual([]);
  });

  it("leaves an existing refresh skill alone", () => {
    const root = tmp();
    const e = ext();
    const skill = join(root, ".claude", "skills", "cairntrail-refresh", "SKILL.md");
    mkdirSync(join(skill, ".."), { recursive: true });
    writeFileSync(skill, "MINE");
    applyClaudeSetup(planClaudeSetup({ root, command: "/c", extensionPath: e }), join(tmp(), "b"));
    expect(readFileSync(skill, "utf8")).toBe("MINE");
  });
});
