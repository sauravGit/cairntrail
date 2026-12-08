#!/usr/bin/env node
// Renders raster brand assets from the SVG sources with Playwright (Chromium).
// Outputs: brand/icon-256.png, brand/favicon-32.png, brand/apple-touch-icon.png,
// brand/social-preview.png (1280x640), packages/vscode/media/icon.png (256).
import { copyFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const b = (f) => join(root, "brand", f);
const mark = readFileSync(b("mark-light.svg"), "utf8");
const markDark = readFileSync(b("mark-dark.svg"), "utf8");
const browser = await chromium.launch();
const page = await browser.newPage();

async function shot(html, w, h, out) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<!doctype html><html><body style="margin:0">${html}</body></html>`);
  await page.screenshot({ path: out, omitBackground: true });
  console.log(`wrote ${out}`);
}
const square = (svg, size, bg) =>
  `<div style="width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;background:${bg};border-radius:${Math.round(size * 0.22)}px">${svg.replace("<svg ", `<svg width="${Math.round(size * 0.82)}" height="${Math.round(size * 0.82)}" `)}</div>`;

await shot(square(mark, 256, "#FBFAF8"), 256, 256, b("icon-256.png"));
await shot(square(mark, 180, "#FBFAF8"), 180, 180, b("apple-touch-icon.png"));
await shot(mark.replace("<svg ", '<svg width="32" height="32" '), 32, 32, b("favicon-32.png"));
await shot(
  `<div style="width:1280px;height:640px;box-sizing:border-box;padding:88px 96px;background:#12100E;color:#F2EEE8;font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;display:flex;flex-direction:column;justify-content:space-between">
    <div style="display:flex;align-items:center;gap:20px">${markDark.replace("<svg ", '<svg width="96" height="96" ')}<span style="font-size:64px;font-weight:700;letter-spacing:-1.5px">Cairn<span style="color:#5CC8B0">trail</span></span></div>
    <div><div style="font-size:58px;font-weight:700;line-height:1.1;letter-spacing:-1px">Leave a trail for the next agent.</div>
    <div style="margin-top:20px;font-size:28px;color:#B9B0A4">Cross-agent continuity for Claude Code and GitHub Copilot Chat, with happens-before semantics.</div></div>
    <div style="font-size:22px;color:#B9B0A4">Open source · Apache-2.0 · local only</div></div>`,
  1280,
  640,
  b("social-preview.png"),
);
copyFileSync(b("icon-256.png"), join(root, "packages/vscode/media/icon.png"));
await browser.close();
