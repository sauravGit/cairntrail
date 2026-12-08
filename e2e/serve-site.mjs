// Minimal static server for site/dist under the Pages base path (/cairntrail/), loopback only.
// Used by the E2E suite and scripts/render-demo.mjs instead of `astro preview`, which detaches.
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../site/dist/", import.meta.url));
const port = Number(process.env.PORT ?? process.argv[2] ?? 4329);
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
  ".xml": "application/xml",
  ".wasm": "application/wasm",
  ".pf_meta": "application/octet-stream",
};
createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  if (!url.pathname.startsWith("/cairntrail/")) {
    res.writeHead(302, { location: "/cairntrail/" }).end();
    return;
  }
  let p = normalize(join(dist, decodeURIComponent(url.pathname.slice("/cairntrail/".length))));
  if (!p.startsWith(dist)) return void res.writeHead(403).end();
  if (existsSync(p) && statSync(p).isDirectory()) p = join(p, "index.html");
  if (!existsSync(p)) {
    res.writeHead(404, { "content-type": "text/html" });
    return void createReadStream(join(dist, "404.html")).pipe(res);
  }
  res.writeHead(200, { "content-type": types[extname(p)] ?? "application/octet-stream" });
  createReadStream(p).pipe(res);
}).listen(port, "127.0.0.1", () => console.log(`site on http://127.0.0.1:${port}/cairntrail/`));
