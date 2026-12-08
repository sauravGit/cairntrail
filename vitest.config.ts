import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts"],
    exclude: ["packages/vscode/test/**", "**/node_modules/**"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    pool: "forks",
    globalSetup: ["./scripts/vitest-global-setup.ts"],
    coverage: {
      provider: "v8",
      include: ["packages/core/src/**", "packages/cli/src/**"],
      reporter: ["text-summary", "json-summary", "lcov"],
      thresholds: { lines: 85, functions: 85, statements: 85, branches: 75 },
    },
  },
});
