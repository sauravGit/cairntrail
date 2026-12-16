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

  for (const width of [390, 768, 1024, 1440]) {
    test(`does not overflow the page at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(URL);
      await expect(page.locator("#items li").first()).toBeVisible();
      const m = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth,
        view: document.documentElement.clientWidth,
        // A table may scroll inside its wrapper but must never be wider than its card.
        spill: [...document.querySelectorAll(".card")].filter((c) => c.scrollWidth > c.clientWidth)
          .length,
      }));
      expect(m.page).toBeLessThanOrEqual(m.view);
      expect(m.spill).toBe(0);
    });
  }

  test("lays cards out in two columns on wide screens and one on narrow ones", async ({ page }) => {
    const cols = async (width: number) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(URL);
      await expect(page.locator("#items li").first()).toBeVisible();
      return page.evaluate(
        () =>
          new Set(
            [...document.querySelectorAll("main > .card")].map((c) =>
              Math.round(c.getBoundingClientRect().left),
            ),
          ).size,
      );
    };
    expect(await cols(1440)).toBe(2);
    expect(await cols(390)).toBe(1);
  });

  test("keeps the header on one line and aligns labels with values", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto(URL);
    await expect(page.locator("#p-name")).toHaveText("limiter");
    const brand = await page.locator(".brand").boundingBox();
    expect(brand && brand.height).toBeLessThan(40);
    const rows = await page.evaluate(() =>
      ["Project id", "Ledger", "Indexed"].map((label) => {
        const dt = [...document.querySelectorAll(".kv dt")].find((d) => d.textContent === label);
        const dd = dt?.nextElementSibling;
        const bottom = (e: Element | null | undefined) => e?.getBoundingClientRect().bottom ?? 0;
        return Math.abs(bottom(dt) - bottom(dd));
      }),
    );
    for (const gap of rows) expect(gap).toBeLessThan(4);
  });

  test("refuses API calls without the token", async ({ request }) => {
    const r = await request.get(`${URL}api/overview`);
    expect(r.status()).toBe(403);
  });
});
