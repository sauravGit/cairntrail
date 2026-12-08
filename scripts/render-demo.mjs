#!/usr/bin/env node
// Renders brand/demo.gif from the project page's animated demo panel (synthetic project).
// It is an illustration of the handoff, labelled as such; the live recording replaces it once
// live acceptance has been run. Requires the built site (pnpm -C site build) and ffmpeg.
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const root = fileURLToPath(new URL("..", import.meta.url));
const preview = spawn(process.execPath, [join(root, "e2e/serve-site.mjs"), "4331"], {
  stdio: "ignore",
});
for (let i = 0; ; i++) {
  try {
    if ((await fetch("http://127.0.0.1:4331/cairntrail/")).ok) break;
  } catch {}
  if (i > 60) throw new Error("site preview did not start");
  await new Promise((r) => setTimeout(r, 500));
}
let box = "";
const dir = mkdtempSync(join(tmpdir(), "ct-demo-"));
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    colorScheme: "dark",
    recordVideo: { dir, size: { width: 1280, height: 720 } },
  });
  const page = await ctx.newPage();
  await page.goto("http://127.0.0.1:4331/cairntrail/");
  await page.locator(".demo").scrollIntoViewIfNeeded();
  const b = await page.locator(".demo").boundingBox();
  if (!b) throw new Error("demo panel not found");
  const pad = 12;
  const even = (n) => Math.round(n / 2) * 2;
  box = `crop=${even(b.width + 2 * pad)}:${even(b.height + 2 * pad)}:${even(b.x - pad)}:${even(b.y - pad)}`;
  await page.waitForTimeout(7000);
  await ctx.close();
} finally {
  await browser.close();
  preview.kill();
}
const video = join(
  dir,
  readdirSync(dir).find((f) => f.endsWith(".webm")),
);
execFileSync("ffmpeg", [
  "-y",
  "-loglevel",
  "error",
  "-i",
  video,
  "-vf",
  `${box},fps=12,scale=760:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse=dither=none`,
  join(root, "brand/demo.gif"),
]);
console.log("wrote brand/demo.gif");
