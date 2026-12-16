import { chmodSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bundledPaths, prepareBundled, resolveCli } from "../src/cli.js";

function tmp(): string {
  return mkdtempSync(join(tmpdir(), "ct-vscode-"));
}
function file(path: string, mode = 0o644): string {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, "x");
  chmodSync(path, mode);
  return path;
}
function bundle(ext: string, engineMode = 0o755): void {
  const b = bundledPaths(ext);
  file(b.cli);
  file(b.engine, engineMode);
}

describe("resolveCli", () => {
  it("prefers the user's setting, then the bundled copy, then the installer's", () => {
    const home = tmp();
    const ext = tmp();
    const installed = file(join(home, ".local", "bin", "cairntrail"), 0o755);
    const custom = file(join(tmp(), "mine"), 0o755);
    expect(resolveCli({ extensionPath: ext, home })?.source).toBe("installed");
    bundle(ext);
    expect(resolveCli({ extensionPath: ext, home })?.source).toBe("bundled");
    expect(resolveCli({ setting: custom, extensionPath: ext, home })).toMatchObject({
      command: custom,
      source: "setting",
    });
    expect(installed).toBeTruthy();
  });

  it("runs the bundled CLI on the host's own runtime with the bundled engine", () => {
    const ext = tmp();
    bundle(ext);
    const spec = resolveCli({ extensionPath: ext, execPath: "/host/Electron", home: tmp() });
    const b = bundledPaths(ext);
    expect(spec).toEqual({
      command: "/host/Electron",
      args: [b.cli],
      env: { ELECTRON_RUN_AS_NODE: "1", CAIRNTRAIL_DEJA_BIN: b.engine },
      source: "bundled",
    });
  });

  it("does not trust a half-bundled extension", () => {
    const ext = tmp();
    file(bundledPaths(ext).cli);
    expect(resolveCli({ extensionPath: ext, home: tmp() })).toBeNull();
  });

  it("ignores a setting that names the installer's location or a missing file", () => {
    const home = tmp();
    const ext = tmp();
    const installed = file(join(home, ".local", "bin", "cairntrail"), 0o755);
    bundle(ext);
    const pinned = resolveCli({ setting: installed, extensionPath: ext, home });
    expect(pinned?.source).toBe("bundled");
    expect(pinned?.ignoredSetting).toBe(installed);
    const gone = resolveCli({ setting: "/no/such/cairntrail", extensionPath: ext, home });
    expect(gone?.source).toBe("bundled");
    expect(gone?.ignoredSetting).toBe("/no/such/cairntrail");
    expect(resolveCli({ setting: "/no/such/cairntrail", home: tmp() })).toBeNull();
  });

  it("returns null when nothing is installed", () => {
    expect(resolveCli({ extensionPath: tmp(), home: tmp() })).toBeNull();
  });
});

describe("prepareBundled", () => {
  it("restores the engine's execute bit, which a VSIX does not keep", () => {
    const ext = tmp();
    bundle(ext, 0o644);
    expect(statSync(bundledPaths(ext).engine).mode & 0o111).toBe(0);
    expect(prepareBundled(ext)).toBe(true);
    expect(statSync(bundledPaths(ext).engine).mode & 0o111).toBe(0o111);
  });

  it("leaves an already executable engine alone and reports a missing one", () => {
    const ext = tmp();
    expect(prepareBundled(ext)).toBe(false);
    bundle(ext, 0o755);
    expect(prepareBundled(ext)).toBe(true);
  });
});
