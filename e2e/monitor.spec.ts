import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const URL = "http://127.0.0.1:4330/";

test.describe("monitor", () => {
  test("shows scope, coverage, ledger, receipts and returned context", async ({ page }) => {
    await page.goto(URL);
    await expect(page.locator("#p-name")).toHaveText("limiter");
    await expect(page.locator("#coverage")).toContainText("Claude Code");
    await expect(page.locator("#items")).toContainText("Use a token bucket limiter");
    await expect(page.locator("#items")).toContainText("Clients are bursty");
    await expect(page.locator("#items")).toContainText("pnpm test");
    await expect(page.locator("#consumers")).toContainText("copilot-chat");
    await expect(page.locator("#returned")).toContainText(/returned/i);
  });

  test("renders transcript text as text, with secrets redacted", async ({ page }) => {
    await page.goto(URL);
    await page.fill("#q", "limiter");
    await page.click('#search-form button[type="submit"]');
    const results = page.locator("#search-results");
    await expect(results).toContainText("onerror");
    await expect(results.locator("img")).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as unknown as { __xss?: number }).__xss),
    ).toBeUndefined();
    await expect(page.locator("body")).not.toContainText("hunter2hunter2");
  });

  test("never shows another project's facts", async ({ page }) => {
    await page.goto(URL);
    await page.fill("#q", "HERON");
    await page.click('#search-form button[type="submit"]');
    await expect(page.locator("#search-results")).toContainText(/no results|0 /i);
    await expect(page.locator("body")).not.toContainText("HERON is");
  });

  test("refresh button re-ingests", async ({ page }) => {
    await page.goto(URL);
    await page.click("#refresh");
    await expect(page.locator("#freshness")).toHaveText(/fresh/i);
  });

  test("has no WCAG A/AA violations", async ({ page }) => {
    await page.goto(URL);
    await expect(page.locator("#items li").first()).toBeVisible();
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  });

  test("refuses API calls without the token", async ({ request }) => {
    const r = await request.get(`${URL}api/overview`);
    expect(r.status()).toBe(403);
  });
});
