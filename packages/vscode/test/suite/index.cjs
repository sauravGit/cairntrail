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
  ]) {
    assert.ok(commands.includes(c), `command ${c} registered`);
  }
  await api.detect();
  if (expect === "registered") {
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
    assert.match(api.reason(), /not a registered project/);
  }
  console.log(`vscode ${vscode.version}: ${expect} scenario passed`);
};
