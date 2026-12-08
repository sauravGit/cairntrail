import { defineConfig } from "vitest/config";

// Mutation testing runs the policy and receipt suites only (fast, deterministic).
export default defineConfig({
  test: {
    include: [
      "packages/core/test/admission.property.test.ts",
      "packages/core/test/scope.test.ts",
      "packages/core/test/ledger.test.ts",
      "packages/core/test/edges.test.ts",
      "packages/core/test/purge-contract.test.ts",
    ],
    testTimeout: 60_000,
    pool: "forks",
    globalSetup: ["./scripts/vitest-global-setup.ts"],
  },
});
