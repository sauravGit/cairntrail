import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";

const repo = fileURLToPath(new URL("../..", import.meta.url));
const release = join(repo, "release");
const VERSION = JSON.parse(readFileSync(join(repo, "packages/cli/package.json"), "utf8"))
  .version as string;
const sha = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");

/** Every file under dir with its hash: used to prove "nothing changed". */
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) out[relative(dir, p)] = sha(p);
      else out[relative(dir, p)] = "link";
    }
  };
  walk(dir);
  return out;
}

interface Box {
  home: string;
  project: string;
  env: NodeJS.ProcessEnv;
}

function box(): Box {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "ct-inst-")));
  const project = join(home, "code", "demo-app");
  mkdirSync(project, { recursive: true });
  // PATH without VS Code's `code`: tests never touch a real editor.
  const env: NodeJS.ProcessEnv = {
    HOME: home,
    PATH: `${join(home, ".local", "bin")}:${process.env.PATH?.split(":")
      .filter((p) => !p.includes("Visual Studio Code") && !p.startsWith("/usr/local/bin"))
      .join(":")}`,
    TMPDIR: join(home, "tmp"),
  };
  mkdirSync(env.TMPDIR as string);
  return { home, project, env };
}

function install(b: Box, ...args: string[]) {
  return spawnSync(
    "bash",
    [
      join(repo, "installer/install.sh"),
      "--from",
      release,
      "--project",
      b.project,
      "--vscode",
      "no",
      ...args,
    ],
    {
      env: b.env,
      encoding: "utf8",
    },
  );
}
function uninstall(b: Box, ...args: string[]) {
  return spawnSync("bash", [join(repo, "installer/uninstall.sh"), ...args], {
    env: b.env,
    encoding: "utf8",
  });
}

describe("installer (macOS)", () => {
  beforeAll(() => {
    if (!existsSync(join(release, "checksums.txt"))) {
      const arch = process.arch === "arm64" ? "arm64" : "amd64";
      execFileSync(process.execPath, [join(repo, "scripts/package-release.mjs"), "--arch", arch], {
        stdio: "inherit",
      });
    }
  });

  it("refuses to run without --project", () => {
    const b = box();
    const r = spawnSync("bash", [join(repo, "installer/install.sh"), "--from", release], {
      env: b.env,
      encoding: "utf8",
    });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/--project DIR is required/);
  });

  it("dry run prints every planned change and the diff, and changes nothing", () => {
    const b = box();
    writeFileSync(
      join(b.project, ".mcp.json"),
      JSON.stringify({ mcpServers: { other: { command: "x" } } }),
    );
    const before = snapshot(b.home);
    const r = install(b, "--dry-run", "--allow-unsigned", "--claude", "yes");
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/install plan/);
    expect(r.stdout).toMatch(/modify {2}.*\.mcp\.json \(backup first\)/);
    expect(r.stdout).toMatch(/\+ {4}"cairntrail": \{/);
    expect(r.stdout).toMatch(/dry run: nothing changed/);
    // The gh CLI (used to verify provenance) keeps its own device id under ~/.local/state/gh.
    const after = Object.fromEntries(
      Object.entries(snapshot(b.home)).filter(([k]) => !k.startsWith(".local/state/gh/")),
    );
    expect(after).toEqual(before);
  });

  it("refuses an artifact whose checksum does not match", () => {
    const b = box();
    const bad = join(b.home, "bad-release");
    cpSync(release, bad, { recursive: true });
    const tarball = readdirSync(bad).find(
      (f) => f.endsWith(".tar.gz") && f.includes(process.arch === "arm64" ? "arm64" : "amd64"),
    ) as string;
    writeFileSync(
      join(bad, tarball),
      Buffer.concat([readFileSync(join(bad, tarball)), Buffer.from("x")]),
    );
    const r = spawnSync(
      "bash",
      [
        join(repo, "installer/install.sh"),
        "--from",
        bad,
        "--project",
        b.project,
        "--allow-unsigned",
        "--yes",
        "--vscode",
        "no",
      ],
      {
        env: b.env,
        encoding: "utf8",
      },
    );
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/checksum mismatch/);
  });

  it("refuses an unattested artifact unless --allow-unsigned is given", () => {
    const b = box();
    const r = install(b, "--yes");
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/provenance attestation/);
  });

  it("installs, registers only the chosen project, configures Claude, re-installs, and uninstall restores exact backups", () => {
    const b = box();
    const original = `${JSON.stringify({ mcpServers: { other: { command: "keep-me" } } }, null, 4)}\n`;
    const mcp = join(b.project, ".mcp.json");
    writeFileSync(mcp, original);
    const origSha = sha(mcp);
    const sibling = join(b.home, "code", "other-app");
    mkdirSync(sibling);

    const r1 = install(b, "--allow-unsigned", "--claude", "yes", "--deny", join(b.home, "code"));
    expect(r1.status, r1.stderr + r1.stdout).toBe(0);
    const cli = join(b.home, ".local", "bin", "cairntrail");
    const merged = JSON.parse(readFileSync(mcp, "utf8"));
    expect(merged.mcpServers.other).toEqual({ command: "keep-me" });
    expect(merged.mcpServers.cairntrail.args).toEqual([
      "mcp",
      "--consumer",
      "claude-code",
      "--project",
      b.project,
    ]);
    expect(merged.mcpServers.cairntrail.command).toBe(cli);
    const skill = readFileSync(
      join(b.project, ".claude/skills/cairntrail-refresh/SKILL.md"),
      "utf8",
    );
    // Claude Code reads YAML frontmatter: it must open on the first line.
    expect(skill).toMatch(/^---\nname: cairntrail-refresh\ndescription: .+\n---\n/);
    const list = JSON.parse(
      execFileSync(cli, ["project", "list", "--json"], { env: b.env, encoding: "utf8" }),
    );
    expect(list.projects.map((p: { root: string }) => p.root)).toEqual([b.project]);
    expect(list.deniedRoots).toEqual([join(b.home, "code")]);
    expect(execFileSync(cli, ["version"], { env: b.env, encoding: "utf8" })).toMatch(
      /deja-vu 0\.25\.4/,
    );
    expect(spawnSync(cli, ["status"], { cwd: sibling, env: b.env }).status).toBe(3);

    const r2 = install(b, "--allow-unsigned", "--claude", "yes");
    expect(r2.status, r2.stderr).toBe(0);
    expect(r2.stdout).toMatch(/project already registered/);
    const manifest = JSON.parse(
      readFileSync(join(b.home, ".local/share/cairntrail-install/manifest.json"), "utf8"),
    );
    const entry = manifest.modified.find((e: { path: string }) => e.path === mcp);
    expect(entry.before).toBe(origSha);
    // A re-install (even within the same second) must not take a second backup or replace
    // the original one with the already-modified file.
    expect(sha(entry.backup)).toBe(origSha);
    const backups = readdirSync(join(b.home, ".local/share/cairntrail-install/backups")).filter(
      (n) => n.includes("-.mcp.json"),
    );
    expect(backups).toHaveLength(1);

    const dry = uninstall(b, "--dry-run");
    expect(dry.stdout).toMatch(/would restore/);
    expect(sha(mcp)).not.toBe(origSha);

    const u = uninstall(b);
    expect(u.status, u.stderr + u.stdout).toBe(0);
    expect(sha(mcp)).toBe(origSha);
    expect(readFileSync(mcp, "utf8")).toBe(original);
    expect(existsSync(join(b.project, ".claude"))).toBe(false);
    expect(existsSync(cli)).toBe(false);
    expect(existsSync(join(b.home, `.local/lib/cairntrail/${VERSION}`))).toBe(false);
    expect(existsSync(join(b.home, ".local/share/cairntrail-install"))).toBe(false);
  });

  it("creates .mcp.json when absent and uninstall removes it; --purge deletes data", () => {
    const b = box();
    const r = install(b, "--allow-unsigned", "--claude", "yes");
    expect(r.status, r.stderr).toBe(0);
    expect(existsSync(join(b.project, ".mcp.json"))).toBe(true);
    const data = join(b.home, "Library/Application Support/Cairntrail");
    expect(statSync(data).isDirectory()).toBe(true);
    // Use the copy the installer placed, as a user would.
    const u = spawnSync(
      "bash",
      [join(b.home, `.local/lib/cairntrail/${VERSION}/uninstall.sh`), "--purge"],
      {
        env: b.env,
        encoding: "utf8",
      },
    );
    expect(u.status, u.stderr).toBe(0);
    expect(existsSync(join(b.project, ".mcp.json"))).toBe(false);
    expect(existsSync(data)).toBe(false);
  });

  it("keeps a config the user edited after install instead of clobbering it", () => {
    const b = box();
    const mcp = join(b.project, ".mcp.json");
    writeFileSync(mcp, '{"mcpServers":{}}\n');
    expect(install(b, "--allow-unsigned", "--claude", "yes").status).toBe(0);
    writeFileSync(mcp, '{"mcpServers":{"mine":{"command":"y"}}}\n');
    const u = uninstall(b);
    expect(u.stdout).toMatch(/kept .*\.mcp\.json: changed since install/);
    expect(readFileSync(mcp, "utf8")).toContain("mine");
  });

  it("installs the binary matching this machine's architecture", () => {
    const b = box();
    expect(install(b, "--allow-unsigned", "--claude", "no").status).toBe(0);
    const v = readFileSync(join(b.home, `.local/lib/cairntrail/${VERSION}/VERSION`), "utf8").split(
      "\n",
    )[1];
    const machine = execFileSync("uname", ["-m"], { encoding: "utf8" }).trim();
    let translated = "0";
    try {
      translated = execFileSync("sysctl", ["-n", "sysctl.proc_translated"], {
        encoding: "utf8",
      }).trim();
    } catch {
      translated = "0";
    }
    expect(v).toBe(machine === "arm64" || translated === "1" ? "arm64" : "amd64");
    const engine = execFileSync(
      "file",
      [join(b.home, `.local/lib/cairntrail/${VERSION}/vendor/deja`)],
      {
        encoding: "utf8",
      },
    );
    expect(engine).toContain(v === "arm64" ? "arm64" : "x86_64");
  });
});
