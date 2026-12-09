import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readActivity } from "../src/activity.js";
import { sanitize } from "../src/mirror.js";
import { projectDirs } from "../src/paths.js";
import { redact, redactDeep } from "../src/redact.js";
import { publishItem, refresh, runIngest, search } from "../src/service.js";
import { claudeSession, copilotSession, register, sandbox } from "./helpers.js";

// Synthetic, well-known example credentials only.
const SECRETS = {
  aws: "AKIAIOSFODNN7EXAMPLE",
  github: `ghp_${"a1B2c3D4e5".repeat(4)}`,
  anthropic: `sk-ant-api03-${"x".repeat(40)}`,
  openai: `sk-proj-${"Q".repeat(40)}`,
  jwt: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U",
  password: "hunter2hunter2",
};

function allFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...allFiles(p));
    else out.push(p);
  }
  return out;
}

describe("redaction", () => {
  it("replaces known credential shapes and keeps surrounding text", () => {
    const r = redact(
      `key ${SECRETS.aws} and Bearer abcdefghijklmnopqrstuvwxyz and password=${SECRETS.password}`,
    );
    expect(r.text).toBe(
      "key [redacted:aws-access-key] and Bearer [redacted:bearer] and password=[redacted:secret-assignment]",
    );
    expect(r.count).toBe(3);
    expect(redact("postgres://user:pa55word@db:5432/x").text).toBe(
      "postgres://user:[redacted:credential-url]@db:5432/x",
    );
    expect(
      redact("-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----").text,
    ).toBe("[redacted:private-key]");
    expect(redact("already [redacted:jwt] here").count).toBe(0);
    expect(redactDeep({ a: [SECRETS.github], n: 3 })).toEqual({
      a: ["[redacted:github-token]"],
      n: 3,
    });
  });

  it("keeps secrets out of the index, ledger, receipts, activity log, search results and handoffs", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    // A bare word like a password has no detectable shape; it is only tested in context (token=, --password).
    const secretLine = Object.entries(SECRETS)
      .filter(([k]) => k !== "password")
      .map(([, v]) => v)
      .join(" ");
    claudeSession(sb, "s1", a.root, [
      { role: "user", text: `deploy with ${secretLine} redactionmarker` },
      { role: "assistant", text: `using token=${SECRETS.password} now` },
    ]);
    copilotSession(sb, "ws", { folder: a.root }, "c1", [
      { user: `copilot ${secretLine} redactionmarker`, reply: "ok" },
    ]);
    runIngest(a, { env: sb.env, roots: sb.roots });
    publishItem(
      a,
      "claude-code",
      {
        kind: "failed_command",
        text: `failed with ${secretLine}`,
        command: `curl -H "Authorization: Bearer ${SECRETS.github}" --password ${SECRETS.password}`,
      },
      sb.env,
    );
    const s = search(a, `redactionmarker ${SECRETS.aws}`, { env: sb.env });
    const r = refresh(a, "copilot-chat", { env: sb.env, roots: sb.roots });
    const dirs = projectDirs(a.id, sb.env);
    const outputs = [JSON.stringify(s), r.handoff, JSON.stringify(readActivity(dirs))];
    // Every derived byte, including the sanitized mirror and the engine's index.
    const derived = allFiles(dirs.root).map((f) => readFileSync(f).toString("latin1"));
    for (const secret of Object.values(SECRETS)) {
      for (const o of [...outputs, ...derived]) expect(o).not.toContain(secret);
    }
    expect(search(a, "redactionmarker", { env: sb.env }).transcriptHits.length).toBe(2);
  });
});

describe("mirror keeps conversation only", () => {
  it("drops Claude Code client records (account, organization, system prompt, request shapes)", () => {
    const lines = [
      {
        type: "attachment",
        attachment: { type: "session_context", context: { userEmail: "someone@example.com" } },
      },
      {
        type: "attachment",
        attachment: { type: "credential_org", organizationUuid: "11111111-2222" },
      },
      {
        type: "attachment",
        attachment: { type: "prompt_snapshot", systemPrompt: ["SYSTEM PROMPT TEXT"] },
      },
      { type: "api-request-blob", text: "system reminder blob" },
      { type: "system", subtype: "stop_hook_summary" },
      { type: "user", sessionId: "s", cwd: "/p", message: { role: "user", content: "keep me" } },
      {
        type: "assistant",
        sessionId: "s",
        message: { role: "assistant", content: [{ type: "text", text: "and me" }] },
      },
      { type: "summary", summary: "a summary" },
      { kind: 2, k: ["requests"], v: [{ message: { text: "copilot line" } }] },
    ];
    const raw = `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`;
    const { text, dropped } = sanitize(raw, true, { claudeConversationOnly: true });
    expect(dropped).toBe(0);
    for (const gone of [
      "someone@example.com",
      "11111111-2222",
      "SYSTEM PROMPT TEXT",
      "system reminder blob",
      "stop_hook_summary",
    ])
      expect(text).not.toContain(gone);
    for (const kept of ["keep me", "and me", "a summary", "copilot line"])
      expect(text).toContain(kept);
    // Copilot Chat agent transcripts use string types too; they are never filtered.
    const copilot = `${JSON.stringify({ type: "user.message", data: { content: "copilot agent" } })}\n`;
    expect(sanitize(copilot, true).text).toContain("copilot agent");
  });

  it("ingest drops client records from a real-shaped Claude Code transcript before mirroring", () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const file = claudeSession(sb, "c1", a.root, [{ role: "user", text: "conversation text" }]);
    appendFileSync(
      file,
      `${JSON.stringify({ type: "attachment", sessionId: "c1", cwd: a.root, attachment: { type: "session_context", context: { userEmail: "owner@example.com" } } })}\n`,
    );
    runIngest(a, { env: sb.env, roots: sb.roots, engine: null });
    const mirror = projectDirs(a.id, sb.env).mirror;
    const all = readdirSync(mirror, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => readFileSync(join(e.parentPath, e.name), "utf8"))
      .join("\n");
    expect(all).toContain("conversation text");
    expect(all).not.toContain("owner@example.com");
  });
});
