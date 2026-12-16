import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claudeSession, copilotSession, sandbox } from "../../core/test/helpers.js";
import { main } from "../src/main.js";

let outBuf = "";
const saved = { ...process.env };
let cwd: string;

beforeEach(() => {
  outBuf = "";
  vi.spyOn(process.stdout, "write").mockImplementation((s: string | Uint8Array) => {
    outBuf += String(s);
    return true;
  });
  cwd = process.cwd();
});
afterEach(() => {
  vi.restoreAllMocks();
  process.env = { ...saved };
  process.chdir(cwd);
});

function useSandbox() {
  const sb = sandbox();
  Object.assign(process.env, sb.env);
  return sb;
}

async function run(...args: string[]): Promise<{ code: number; out: string }> {
  outBuf = "";
  const code = await main(args);
  return { code, out: outBuf };
}

describe("cli", () => {
  it("prints help and version", async () => {
    useSandbox();
    expect((await run()).out).toMatch(/leave a trail for the next agent/);
    expect((await run("help")).out).toMatch(/project add <root>/);
    expect((await run("version")).out).toMatch(/engine deja-vu 0\.25\.4 \(pinned\)/);
  });

  it("registers, lists, finds, denies and removes projects", async () => {
    const sb = useSandbox();
    const root = join(sb.code, "alpha", "app");
    mkdirSync(root, { recursive: true });
    expect((await run("deny", sb.code)).out).toMatch(/denied/);
    await expect(run("project", "add", sb.code)).rejects.toThrow(/denied container/);
    expect((await run("project", "add", root, "--name", "Alpha")).out).toMatch(/registered Alpha/);
    expect((await run("project", "list")).out).toContain(root);
    expect(JSON.parse((await run("project", "list", "--json")).out).projects).toHaveLength(1);
    expect((await run("project", "which", join(root))).code).toBe(0);
    const miss = await run("project", "which", sb.code, "--json");
    expect(miss.code).toBe(3);
    expect(miss.out.trim()).toBe("null");
    expect((await run("project", "which", sb.code)).out).toMatch(/not inside a registered project/);
    await expect(run("project", "add", root, "--json")).rejects.toThrow(/already registered/);
  });

  it("rejects a partly numeric revision or exit code before writing anything", async () => {
    const sb = useSandbox();
    const root = join(sb.code, "gamma", "svc");
    mkdirSync(root, { recursive: true });
    await run("project", "add", root);
    process.chdir(root);
    const base = ["publish", "--agent", "claude-code", "--text", "t"];
    await run(...base, "--kind", "decision", "--rationale", "r");
    const head = async () => (await run("status", "--json")).out.match(/"ledgerHead": (\d+)/)?.[1];
    expect(await head()).toBe("1");
    for (const bad of ["1.9", "2oops", "", "0", "1e1", " 1", "0x1"])
      await expect(
        run(...base, "--kind", "decision", "--rationale", "r", "--supersedes", bad),
        `--supersedes ${JSON.stringify(bad)}`,
      ).rejects.toThrow(/--supersedes must be a whole number/);
    for (const bad of ["2oops", "1.5", "", "1e1", "0x1", "+2"])
      await expect(
        run(...base, "--kind", "failed_command", "--command", "c", "--exit-code", bad),
        `--exit-code ${JSON.stringify(bad)}`,
      ).rejects.toThrow(/--exit-code must be a whole number/);
    await expect(run("monitor", "--port", "80x")).rejects.toThrow(/--port must be a whole number/);
    expect(await head()).toBe("1");
    expect(
      (await run(...base, "--kind", "decision", "--rationale", "r", "--supersedes", "1", "--json"))
        .out,
    ).toMatch(/"supersedes": 1/);
    expect(
      (await run(...base, "--kind", "failed_command", "--command", "c", "--exit-code=-1", "--json"))
        .out,
    ).toMatch(/"exitCode": -1/);
    expect(await head()).toBe("3");
  });

  it("runs the continuity loop from inside a project directory", async () => {
    const sb = useSandbox();
    const root = join(sb.code, "beta", "svc");
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "limits.ts"), "export const n = 1;\n");
    await run("project", "add", root);
    process.chdir(root);
    claudeSession(sb, "s1", root, [{ role: "user", text: "clitranscriptword hello" }]);
    copilotSession(sb, "ws", { folder: root }, "c1", [
      { user: "copilot clitranscriptword", reply: "ok" },
    ]);
    expect((await run("ingest")).out).toMatch(/Claude Code \(CLI\): 1 admitted/);
    expect((await run("ingest", "--json")).out).toMatch(/"coverage"/);
    const pub = await run(
      "publish",
      "--agent",
      "claude-code",
      "--kind",
      "failed_command",
      "--text",
      "tests fail",
      "--command",
      "pnpm test",
      "--exit-code",
      "1",
      "--file",
      "limits.ts",
      "--evidence",
      "ci log",
    );
    expect(pub.out).toMatch(/published rev 1/);
    expect(
      (
        await run(
          "publish",
          "--agent",
          "copilot-chat",
          "--kind",
          "decision",
          "--text",
          "x",
          "--supersedes",
          "1",
          "--rationale",
          "r",
          "--json",
        )
      ).out,
    ).toMatch(/"rev": 2/);
    const r = await run("refresh", "--consumer", "copilot-chat");
    expect(r.out).toMatch(/Cairntrail handoff/);
    expect(
      (await run("refresh", "--consumer", "copilot-chat", "--skip-ingest", "--json")).out,
    ).toMatch(/"receipt"/);
    expect((await run("search", "clitranscriptword")).out).toMatch(/2 transcript hit/);
    expect((await run("search", "clitranscriptword", "--json")).out).toMatch(/"transcriptHits"/);
    expect((await run("search", "nothingmatchesthis")).code).toBe(1);
    expect((await run("status")).out).toMatch(/consumer copilot-chat: acquired rev 2/);
    expect((await run("status", "--json")).out).toMatch(/"ledgerHead": 2/);
    expect((await run("status")).out).not.toMatch(/ledger fault/);
    expect((await run("status", "--json")).out).toMatch(/"ledgerUnreadableLine": null/);
    expect((await run("sources")).out).toMatch(/claude-code/);
    expect((await run("sources", "--json")).out).toMatch(/"roots"/);
    expect((await run("doctor")).out).toMatch(/engine ok/);
  });

  it("inspect --consumer states whether the handoff matches its delivery receipt", async () => {
    const sb = useSandbox();
    const root = join(sb.code, "gamma", "svc");
    mkdirSync(root, { recursive: true });
    await run("project", "add", root);
    process.chdir(root);
    await run("publish", "--agent", "claude-code", "--kind", "note", "--text", "hello");
    await run("refresh", "--consumer", "copilot-chat", "--skip-ingest");
    expect((await run("inspect", "--consumer", "copilot-chat")).out).toMatch(
      /sha256 matches the delivery receipt/,
    );
    const base = join(sb.env.CAIRNTRAIL_HOME ?? "", "projects");
    const [project] = readdirSync(base);
    const f = join(base, project as string, "handoffs", "copilot-chat.json");
    const h = JSON.parse(readFileSync(f, "utf8"));
    h.handoff += "\nINJECTED";
    // The stored hash is edited too: only the delivery receipt can expose this.
    h.handoffSha256 = createHash("sha256").update(h.handoff).digest("hex");
    writeFileSync(f, JSON.stringify(h));
    expect((await run("inspect", "--consumer", "copilot-chat")).out).toMatch(
      /DOES NOT MATCH the delivery receipt/,
    );
  });

  it("inspect reports nothing for an empty handoff and only checkpoints for a checkpoint-only one", async () => {
    const sb = useSandbox();
    const root = join(sb.code, "delta", "svc");
    mkdirSync(root, { recursive: true });
    await run("project", "add", root);
    process.chdir(root);
    await run("refresh", "--consumer", "copilot-chat", "--skip-ingest");
    expect((await run("inspect")).out).toMatch(/contained: nothing/);
    await run("publish", "--agent", "claude-code", "--kind", "note", "--text", "hello");
    await run("refresh", "--consumer", "copilot-chat", "--skip-ingest");
    const out = (await run("inspect")).out;
    expect(out).toMatch(/contained: saved checkpoints\s/);
    expect(out).not.toMatch(/contained:[^\n]*transcript evidence/);
  });

  it("refuses to act outside a registered project and needs --yes to purge", async () => {
    const sb = useSandbox();
    process.chdir(sb.code);
    await expect(run("status")).rejects.toThrow(/not inside a registered project/);
    await expect(run("purge", "--all")).rejects.toThrow(/--yes/);
    await expect(run("purge", "--project", "nope", "--yes")).rejects.toThrow(
      /registered root or a project id/,
    );
    await expect(run("bogus")).rejects.toThrow(/unknown command/);
    await expect(run("search")).rejects.toThrow();
  });

  it("purges one project or everything", async () => {
    const sb = useSandbox();
    const root = join(sb.code, "gamma");
    mkdirSync(root, { recursive: true });
    const id = JSON.parse((await run("project", "add", root, "--json")).out).id as string;
    await run(
      "publish",
      "--project",
      root,
      "--agent",
      "claude-code",
      "--kind",
      "note",
      "--text",
      "x",
    );
    expect((await run("purge", "--project", root, "--yes")).out).toMatch(new RegExp(id));
    expect((await run("project", "remove", root)).out).toMatch(/unregistered/);
    expect((await run("purge", "--all", "--yes")).out).toMatch(/deleted/);
  });
});
