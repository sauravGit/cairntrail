import { request } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { publishItem } from "../../core/src/service.js";
import { claudeSession, mkProject, register, sandbox } from "../../core/test/helpers.js";
import { createServer } from "../src/mcp.js";
import { escapeHtml, type Monitor, startMonitor } from "../src/monitor/server.js";

async function connect(
  projectRoot: string,
  consumer: "claude-code" | "copilot-chat",
  env: NodeJS.ProcessEnv,
) {
  const { server } = createServer({ projectRoot, consumer, env });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

const text = (r: unknown) =>
  ((r as { content: { text: string }[] }).content[0]?.text ?? "") as string;

describe("MCP server", () => {
  it("refuses to start outside a registered project", async () => {
    const sb = sandbox();
    const other = mkProject(sb, "unregistered");
    expect(() =>
      createServer({ projectRoot: other, consumer: "claude-code", env: sb.env }),
    ).toThrow(/not inside a registered project/);
    expect(() =>
      createServer({ projectRoot: sb.code, consumer: "claude-code", env: sb.env }),
    ).toThrow();
  });

  it("Claude publishes, Copilot refreshes and sees it with a receipt; search stays scoped", async () => {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    const b = register(sb, "beta/app");
    claudeSession(sb, "sb", b.root, [{ role: "user", text: "negativecontrol beta fact" }]);
    const claude = await connect(a.root, "claude-code", sb.env);
    const tools = await claude.listTools();
    expect(tools.tools.map((t) => t.name).sort()).toEqual([
      "cairntrail_publish",
      "cairntrail_refresh",
      "cairntrail_search",
      "cairntrail_status",
    ]);
    const pub = await claude.callTool({
      name: "cairntrail_publish",
      arguments: { kind: "decision", text: "cache with LRU", rationale: "bounded memory" },
    });
    expect(text(pub)).toMatch(/Published rev 1/);
    const copilot = await connect(a.root, "copilot-chat", sb.env);
    const r = text(await copilot.callTool({ name: "cairntrail_refresh", arguments: {} }));
    expect(r).toContain("cache with LRU");
    expect(r).toMatch(/Receipt: [0-9a-f-]{36} \(consumer copilot-chat, ledger rev 0 -> 1\)/);
    // A second tab on the same consumer has its own position: without `since` it sees all.
    const otherTab = text(await copilot.callTool({ name: "cairntrail_refresh", arguments: {} }));
    expect(otherTab).toContain("Changed since this conversation last refreshed (rev 0 -> 1)");
    expect(otherTab).toContain("since=1");
    const again = text(
      await copilot.callTool({ name: "cairntrail_refresh", arguments: { since: 1 } }),
    );
    expect(again).toContain("No new publications.");
    const s = text(
      await copilot.callTool({
        name: "cairntrail_search",
        arguments: { query: "negativecontrol" },
      }),
    );
    expect(s).toMatch(/0 transcript hit\(s\), 0 ledger item\(s\)/);
  });
});

describe("monitor security", () => {
  let m: Monitor | undefined;
  afterEach(async () => {
    await m?.close();
    m = undefined;
  });

  const raw = (
    path: string,
    opts: { method?: string; headers?: Record<string, string>; body?: string } = {},
  ): Promise<{ status: number; body: string; headers: Record<string, unknown> }> => {
    const u = new URL((m as Monitor).url);
    return new Promise((resolve, reject) => {
      const req = request(
        {
          host: "127.0.0.1",
          port: u.port,
          path,
          method: opts.method ?? "GET",
          headers: { host: u.host, ...opts.headers },
        },
        (res) => {
          let body = "";
          res.on("data", (c) => {
            body += c;
          });
          res.on("end", () => resolve({ status: res.statusCode ?? 0, body, headers: res.headers }));
        },
      );
      req.on("error", reject);
      if (opts.body) req.write(opts.body);
      req.end();
    });
  };

  async function boot() {
    const sb = sandbox();
    const a = register(sb, "alpha/app");
    publishItem(
      a,
      "claude-code",
      { kind: "note", text: "<img src=x onerror=alert(1)> AKIAIOSFODNN7EXAMPLE" },
      sb.env,
    );
    m = await startMonitor({ project: a, env: sb.env });
    return { sb, a, token: m.token };
  }

  it("binds loopback only and serves strict security headers", async () => {
    await boot();
    expect((m as Monitor).server.address()).toMatchObject({ address: "127.0.0.1" });
    const r = await raw("/");
    expect(r.status).toBe(200);
    expect(String(r.headers["content-security-policy"])).toContain("script-src 'self'");
    expect(r.headers["access-control-allow-origin"]).toBeUndefined();
    expect(r.headers["x-frame-options"]).toBe("DENY");
  });

  it("rejects DNS-rebinding Host headers", async () => {
    await boot();
    const port = new URL((m as Monitor).url).port;
    expect((await raw("/", { headers: { host: `evil.example:${port}` } })).status).toBe(421);
    expect((await raw("/", { headers: { host: "127.0.0.1:1" } })).status).toBe(421);
    expect((await raw("/", { headers: { host: `localhost:${port}` } })).status).toBe(200);
  });

  it("requires the token for every API call and refuses cross-origin and cross-site requests", async () => {
    const { token } = await boot();
    expect((await raw("/api/overview")).status).toBe(403);
    expect(
      (await raw("/api/overview", { headers: { "x-cairntrail-token": "0".repeat(64) } })).status,
    ).toBe(403);
    expect((await raw("/api/overview", { headers: { "x-cairntrail-token": token } })).status).toBe(
      200,
    );
    expect(
      (
        await raw("/api/overview", {
          headers: { "x-cairntrail-token": token, origin: "https://evil.example" },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await raw("/api/overview", {
          headers: { "x-cairntrail-token": token, "sec-fetch-site": "cross-site" },
        })
      ).status,
    ).toBe(403);
  });

  it("CSRF: POST needs token, same Origin and JSON content type", async () => {
    const { token } = await boot();
    const origin = (m as Monitor).url.replace(/\/$/, "");
    const post = (headers: Record<string, string>) =>
      raw("/api/refresh", { method: "POST", headers, body: "{}" });
    expect((await post({ origin, "content-type": "application/json" })).status).toBe(403);
    expect(
      (await post({ "x-cairntrail-token": token, "content-type": "application/json" })).status,
    ).toBe(403);
    expect(
      (await post({ "x-cairntrail-token": token, origin, "content-type": "text/plain" })).status,
    ).toBe(415);
    expect(
      (await post({ "x-cairntrail-token": token, origin, "content-type": "application/json" }))
        .status,
    ).toBe(200);
  });

  it("returns redacted JSON and never renders transcript text as HTML", async () => {
    const { token } = await boot();
    const r = await raw("/api/overview", { headers: { "x-cairntrail-token": token } });
    expect(r.body).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(String(r.headers["content-type"])).toContain("application/json");
    const page = await raw("/");
    expect(page.body).not.toContain("onerror");
    expect(escapeHtml(`<script>"'&\``)).toBe("&#60;script&#62;&#34;&#39;&#38;&#96;");
  });

  it("serves only allow-listed static files", async () => {
    await boot();
    expect((await raw("/static/app.js")).status).toBe(200);
    expect((await raw("/static/../server.ts")).status).toBe(404);
    expect((await raw("/static/%2e%2e%2fserver.ts")).status).toBe(404);
  });
});
