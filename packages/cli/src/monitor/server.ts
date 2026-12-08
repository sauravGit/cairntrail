import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Engine,
  type ProjectRecord,
  projectDirs,
  readActivity,
  readLedger,
  readReceipts,
  redactDeep,
  redactText,
  resolveItems,
  returnedHandoffs,
  runIngest,
  search,
  status,
} from "@cairntrail/core";
import { VERSION } from "../version.js";

export interface MonitorOptions {
  project: ProjectRecord;
  port?: number;
  env?: NodeJS.ProcessEnv;
  staticDir?: string;
}

export interface Monitor {
  server: Server;
  url: string;
  token: string;
  close(): Promise<void>;
}

const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Cache-Control": "no-store",
};

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"'`]/g, (c) => `&#${c.charCodeAt(0)};`);
}

function defaultStaticDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  // Bundled: dist/static. Source (tests): src/monitor/static.
  for (const c of [
    join(here, "static"),
    join(here, "monitor", "static"),
    here.endsWith("monitor") ? join(here, "static") : "",
  ]) {
    try {
      readFileSync(join(c, "app.js"));
      return c;
    } catch {
      // try next
    }
  }
  return join(here, "static");
}

/**
 * Loopback-only monitor. Defenses:
 * - binds 127.0.0.1 only;
 * - DNS rebinding: Host must be 127.0.0.1:<port> or localhost:<port>;
 * - CSRF and cross-origin reads: every /api call needs the per-process token that
 *   only the same-origin page can read; state changes also need a same-origin
 *   Origin, Sec-Fetch-Site same-origin (when sent) and a JSON content type;
 * - no CORS headers; strict CSP with no inline script; all transcript text is
 *   rendered with textContent on the client and escaped in server HTML.
 */
export async function startMonitor(opts: MonitorOptions): Promise<Monitor> {
  const env = opts.env ?? process.env;
  const token = randomBytes(32).toString("hex");
  const staticDir = opts.staticDir ?? defaultStaticDir();
  const project = opts.project;
  let port = 0;

  const allowedHosts = () => new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const allowedOrigins = () => new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]);

  const send = (res: ServerResponse, code: number, body: string | Buffer, type: string) => {
    res.writeHead(code, { ...SECURITY_HEADERS, "Content-Type": type });
    res.end(body);
  };
  const json = (res: ServerResponse, code: number, value: unknown) =>
    send(res, code, JSON.stringify(redactDeep(value)), "application/json; charset=utf-8");

  const tokenOk = (req: IncomingMessage) => {
    const got = Buffer.from(String(req.headers["x-cairntrail-token"] ?? ""));
    const want = Buffer.from(token);
    return got.length === want.length && timingSafeEqual(got, want);
  };

  const overview = () => {
    const dirs = projectDirs(project.id, env);
    const s = status(project, env);
    const items = resolveItems(project, readLedger(dirs));
    const receipts = readReceipts(dirs, 100).reverse();
    const returned = returnedHandoffs(project, env).map((h) => {
      const laterPublish = items.find(
        (i) => i.item.agent === h.consumer && i.item.at > h.returnedAt,
      );
      return {
        ...h,
        usedEvidence: laterPublish
          ? `agent published rev ${laterPublish.item.rev} after this context was returned`
          : "not observed: Cairntrail cannot see whether the agent used it",
      };
    });
    return {
      version: VERSION,
      project,
      status: s,
      items,
      receipts,
      activity: readActivity(dirs, 150),
      returned,
    };
  };

  const timeline = () => {
    const dirs = projectDirs(project.id, env);
    const items = readLedger(dirs).map((p) => ({
      at: p.at,
      agent: p.agent,
      source: "ledger",
      text: `${p.kind}: ${p.text}`,
    }));
    let sessions: { at: string; agent: string; source: string; text: string }[] = [];
    try {
      sessions = new Engine(dirs).last(60).map((x) => ({
        at: x.updated,
        agent: x.harness === "claude" ? "claude-code" : x.harness,
        source: "transcript",
        text: redactText(x.title ?? x.id),
      }));
    } catch {
      sessions = [];
    }
    return [...items, ...sessions].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200);
  };

  const readBody = (req: IncomingMessage) =>
    new Promise<string>((resolve, reject) => {
      let size = 0;
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => {
        size += c.length;
        if (size > 16_384) {
          reject(new Error("body too large"));
          req.destroy();
        } else chunks.push(c);
      });
      req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      req.on("error", reject);
    });

  const handler = async (req: IncomingMessage, res: ServerResponse) => {
    const host = String(req.headers.host ?? "");
    if (!allowedHosts().has(host)) return send(res, 421, "misdirected request", "text/plain");
    const url = new URL(req.url ?? "/", `http://${host}`);
    const origin = req.headers.origin;
    if (origin !== undefined && !allowedOrigins().has(String(origin))) {
      return send(res, 403, "cross-origin request refused", "text/plain");
    }
    const site = req.headers["sec-fetch-site"];
    if (url.pathname.startsWith("/api/")) {
      if (site !== undefined && site !== "same-origin" && site !== "none") {
        return send(res, 403, "cross-site request refused", "text/plain");
      }
      if (!tokenOk(req)) return send(res, 403, "missing or invalid token", "text/plain");
    }
    try {
      if (req.method === "GET" && url.pathname === "/") {
        const html = readFileSync(join(staticDir, "index.html"), "utf8")
          .replace("{{TOKEN}}", escapeHtml(token))
          .replace("{{PROJECT}}", escapeHtml(project.name));
        return send(res, 200, html, "text/html; charset=utf-8");
      }
      if (req.method === "GET" && url.pathname.startsWith("/static/")) {
        const name = url.pathname.slice("/static/".length);
        const types: Record<string, string> = {
          "app.js": "text/javascript; charset=utf-8",
          "app.css": "text/css; charset=utf-8",
          "logo.svg": "image/svg+xml",
          "tokens.css": "text/css; charset=utf-8",
        };
        const type = types[name];
        if (!type) return send(res, 404, "not found", "text/plain");
        return send(res, 200, readFileSync(join(staticDir, name)), type);
      }
      if (req.method === "GET" && url.pathname === "/api/overview")
        return json(res, 200, overview());
      if (req.method === "GET" && url.pathname === "/api/timeline")
        return json(res, 200, timeline());
      if (req.method === "GET" && url.pathname === "/api/search") {
        const q = (url.searchParams.get("q") ?? "").slice(0, 500);
        if (!q.trim()) return json(res, 400, { error: "empty query" });
        return json(res, 200, search(project, q, { env, limit: 15, actor: "monitor" }));
      }
      if (req.method === "POST" && url.pathname === "/api/refresh") {
        if (origin === undefined) return send(res, 403, "origin required", "text/plain");
        if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) {
          return send(res, 415, "application/json required", "text/plain");
        }
        await readBody(req);
        runIngest(project, { env, actor: "monitor" });
        return json(res, 200, overview());
      }
      return send(res, 404, "not found", "text/plain");
    } catch (e) {
      return json(res, 500, { error: redactText((e as Error).message) });
    }
  };

  const server = createServer((req, res) => {
    handler(req, res).catch(() => send(res, 500, "error", "text/plain"));
  });
  await new Promise<void>((resolve) => server.listen(opts.port ?? 0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
  return {
    server,
    token,
    url: `http://127.0.0.1:${port}/`,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}
