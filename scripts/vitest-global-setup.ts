import { execFileSync } from "node:child_process";

/** Tests that spawn separate processes import the built core, so build it first. */
export default function setup(): void {
  execFileSync("pnpm", ["-C", "packages/core", "build"], { stdio: "inherit" });
}
