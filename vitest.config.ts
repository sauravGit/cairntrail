import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "packages/*/test/**/*.test.ts",
      "installer/test/**/*.test.ts",
      "scripts/agent-fix/test/**/*.test.mjs",
      "scripts/test/**/*.test.mjs",
      "packages/vscode/unit/**/*.test.ts",
    ],
    exclude: ["packages/vscode/test/**", "**/node_modules/**"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    pool: "forks",
    globalSetup: ["./scripts/vitest-global-setup.ts"],
    coverage: {
      provider: "v8",
      include: ["packages/core/src/**/*.ts", "packages/cli/src/**/*.ts"],
      reporter: ["text-summary", "json-summary", "lcov"],
      // Justified in docs/adr/0006-testing-strategy.md: branches exclude Linux/Windows path branches unreachable on macOS-only CI.
      thresholds: { lines: 85, functions: 85, statements: 85, branches: 72 },
    },
  },
});
