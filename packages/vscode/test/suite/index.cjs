// Runs inside the VS Code extension host (@vscode/test-electron). No test framework:
// each check throws on failure, which fails the run.
const assert = require("node:assert/strict");
const vscode = require("vscode");

async function waitFor(fn, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 200));
  }
}

module.exports.run = async () => {
  const expect = process.env.CT_EXPECT;
  const ext = vscode.extensions.getExtension("cairntrail.cairntrail-vscode");
  assert.ok(ext, "extension present");
  const api = await ext.activate();
  const commands = await vscode.commands.getCommands(true);
  for (const c of [
    "cairntrail.refresh",
    "cairntrail.openMonitor",
    "cairntrail.copyRefreshPrompt",
    "cairntrail.menu",
    "cairntrail.setupProject",
    "cairntrail.setupClaudeCode",
  ]) {
    assert.ok(commands.includes(c), `command ${c} registered`);
  }
  await api.detect();
  if (expect === "bundled") {
    // A clean install: no separate Node, installer or cairntrail on PATH. The extension must run
    // the CLI and engine it carries, on the host's own runtime.
    const { spawn } = require("node:child_process");
    const p = api.project();
    assert.ok(p, `project detected (${api.reason()})`);
    assert.equal(p.root, process.env.CT_PROJECT_ROOT);
    const defs = api.definitions();
    assert.equal(defs.length, 1, "one MCP server definition");
    const d = defs[0];
    assert.equal(d.command, process.execPath, "runs on the extension host's own runtime");
    assert.match(d.args[0], /bundled[\\/]cli[\\/]cairntrail\.mjs$/);
    assert.equal(d.env.ELECTRON_RUN_AS_NODE, "1");
    assert.match(d.env.CAIRNTRAIL_DEJA_BIN, /bundled[\\/]vendor[\\/]deja$/);
    await waitFor(() => api.statusText().includes(`Cairntrail: ${p.name}`));
    // The MCP server answers a real initialize handshake.
    const reply = await new Promise((resolve, reject) => {
      const child = spawn(d.command, d.args, { env: { ...process.env, ...d.env } });
      let out = "";
      const t = setTimeout(() => {
        child.kill();
        reject(new Error(`no MCP reply within 20s: ${out}`));
      }, 20000);
      child.stdout.on("data", (b) => {
        out += b.toString();
        if (out.includes("\n")) {
          clearTimeout(t);
          child.kill();
          resolve(out);
        }
      });
      child.on("error", reject);
      child.stdin.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2024-11-05",
            capabilities: {},
            clientInfo: { name: "ct", version: "0" },
          },
        })}\n`,
      );
    });
    assert.match(reply, /"serverInfo"/);
    assert.match(reply, /cairntrail/i);
  } else if (expect === "registered") {
    const p = api.project();
    assert.ok(p, `project detected (${api.reason()})`);
    assert.equal(p.root, process.env.CT_PROJECT_ROOT);
    const defs = api.definitions();
    assert.equal(defs.length, 1, "one MCP server definition");
    assert.deepEqual(defs[0].args, [
      "mcp",
      "--consumer",
      "copilot-chat",
      "--project",
      process.env.CT_PROJECT_ROOT,
    ]);
    await waitFor(() => api.statusText().includes(`Cairntrail: ${p.name}`));
    await vscode.commands.executeCommand("cairntrail.copyRefreshPrompt");
    assert.match(await vscode.env.clipboard.readText(), /cairntrail_refresh/);
  } else {
    assert.equal(api.project(), null, "no project for an unregistered folder");
    assert.equal(api.definitions().length, 0, "no MCP server outside a registered project");
    assert.match(api.reason(), /not set up for Cairntrail yet/);
  }
  console.log(`vscode ${vscode.version}: ${expect} scenario passed`);
};
