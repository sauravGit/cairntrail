// Generates tokens.css from tokens.json. Shared by the monitor UI, docs site and project page.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const t = JSON.parse(readFileSync(join(here, "tokens.json"), "utf8"));
const vars = (o, prefix) =>
  Object.entries(o)
    .map(([k, v]) => `  --ct-${prefix}${k}: ${v};`)
    .join("\n");
const common = [vars(t.font, "font-"), vars(t.radius, "radius-"), vars(t.space, "space-")].join(
  "\n",
);
const css = `/* Generated from brand/tokens.json by brand/build-tokens.mjs. Do not edit. */
:root {
${common}
${vars(t.color.light, "")}
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
${vars(t.color.dark, "")}
    color-scheme: dark;
  }
}
:root[data-theme="dark"] {
${vars(t.color.dark, "")}
  color-scheme: dark;
}
`;
for (const out of process.argv.slice(2).length
  ? process.argv.slice(2)
  : [join(here, "tokens.css")]) {
  writeFileSync(out, css);
  console.log(`wrote ${out}`);
}
