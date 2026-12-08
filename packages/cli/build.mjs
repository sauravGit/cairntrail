import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

mkdirSync("dist", { recursive: true });
const result = await build({
  metafile: true,
  entryPoints: ["src/main.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node26",
  outfile: "dist/cairntrail.mjs",
  banner: {
    js: "#!/usr/bin/env node\nimport { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
  legalComments: "linked",
  sourcemap: true,
});
writeFileSync("dist/meta.json", JSON.stringify(result.metafile));
cpSync("src/monitor/static", "dist/static", { recursive: true });
console.log("built dist/cairntrail.mjs");
