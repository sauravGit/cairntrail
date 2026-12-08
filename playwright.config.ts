import { defineConfig, devices } from "@playwright/test";

// E2E for the loopback monitor and the docs site, each in light and dark themes.
export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  fullyParallel: false,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  projects: [
    { name: "light", use: { ...devices["Desktop Chrome"], colorScheme: "light" } },
    { name: "dark", use: { ...devices["Desktop Chrome"], colorScheme: "dark" } },
  ],
  webServer: [
    {
      command: "node e2e/monitor-fixture.mjs",
      url: "http://127.0.0.1:4330/",
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: "node e2e/serve-site.mjs 4329",
      url: "http://127.0.0.1:4329/cairntrail/",
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
