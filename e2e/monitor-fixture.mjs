// Starts the monitor on a synthetic project for the Playwright E2E suite.
// Everything lives in a throwaway directory; no real transcripts are read.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("..", import.meta.url));
const cli = join(repo, "packages/cli/dist/cairntrail.mjs");
const base = realpathSync.native(mkdtempSync(join(tmpdir(), "ct-e2e-")));
const home = join(base, "home");
const root = join(home, "code", "limiter");
const other = join(home, "code", "other-app");
const claudeRoot = join(home, ".claude", "projects");
for (const d of [root, other, claudeRoot]) mkdirSync(d, { recursive: true });
writeFileSync(join(root, "limits.ts"), "export const RATE = 10;\n");

const env = {
  ...process.env,
  HOME: home,
  CAIRNTRAIL_HOME: join(base, "data"),
  CAIRNTRAIL_CLAUDE_ROOT: claudeRoot,
  CAIRNTRAIL_VSCODE_USER_DIRS: join(home, "vscode-user"),
};
const run = (...args) =>
  execFileSync(process.execPath, [cli, ...args], { env, cwd: root, encoding: "utf8" });

function session(id, cwd, texts) {
  const dir = join(claudeRoot, cwd.replace(/[^a-zA-Z0-9]/g, "-"));
  mkdirSync(dir, { recursive: true });
  const lines = texts.map((text, i) =>
    JSON.stringify({
      type: i % 2 ? "assistant" : "user",
      sessionId: id,
      cwd,
      timestamp: new Date(Date.parse("2026-11-01T10:00:00Z") + i * 1000).toISOString(),
      message:
        i % 2
          ? { role: "assistant", content: [{ type: "text", text }] }
          : { role: "user", content: text },
    }),
  );
  writeFileSync(join(dir, `${id}.jsonl`), `${lines.join("\n")}\n`);
}

run("project", "add", root);
session("s-limiter", root, [
  'Add a limiter. <img src=x onerror="window.__xss=1"> token=hunter2hunter2',
  "Token bucket chosen for bursty clients.",
]);
session("s-other", other, ["The codename of this project is HERON."]);
run(
  "publish",
  "--agent",
  "claude-code",
  "--kind",
  "objective",
  "--text",
  "Rate-limit the public API",
);
run(
  "publish",
  "--agent",
  "claude-code",
  "--kind",
  "decision",
  "--text",
  "Use a token bucket limiter",
  "--rationale",
  "Clients are bursty",
  "--file",
  "limits.ts",
);
run(
  "publish",
  "--agent",
  "claude-code",
  "--kind",
  "rejected",
  "--text",
  "Fixed window: boundary bursts",
);
run(
  "publish",
  "--agent",
  "claude-code",
  "--kind",
  "failed_command",
  "--text",
  "No package.json yet",
  "--command",
  "pnpm test",
  "--exit-code",
  "1",
);
run("publish", "--agent", "claude-code", "--kind", "next_step", "--text", "Add a jitter test");
run("refresh", "--consumer", "copilot-chat");

const port = process.env.MONITOR_PORT ?? "4330";
const child = spawn(process.execPath, [cli, "monitor", "--port", port], {
  env,
  cwd: root,
  stdio: "inherit",
});
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => child.kill(s));
