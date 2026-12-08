import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readActivity } from "../src/activity.js";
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
