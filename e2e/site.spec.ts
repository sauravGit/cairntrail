import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const BASE = "http://127.0.0.1:4329/cairntrail/";
const DOCS = [
  "docs/quick-start/",
  "docs/how-it-works/",
  "docs/security/",
  "docs/compatibility/",
  "docs/spec/continuity-profile-v0-1/",
];

async function axe(page: import("@playwright/test").Page) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  return r.violations.map(
    (v) =>
      `${v.id}: ${v.nodes
        .map((n) => n.target.join(" "))
        .slice(0, 3)
        .join(", ")}`,
  );
}

test.describe("project page", () => {
  test("hero, sections and install tabs", async ({ page }) => {
    await page.goto(BASE);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Leave a trail for the next agent.",
    );
    for (const h of ["How it works", "What carries over", "Trust and privacy", "Install"]) {
      await expect(page.getByRole("heading", { level: 2, name: h })).toBeVisible();
    }
    const brew = page.getByRole("tab", { name: "Homebrew" });
    await page.getByRole("tab", { name: "macOS installer" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(brew).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#panel-brew")).toBeVisible();
    await expect(page.locator("#panel-macos")).toBeHidden();
  });

  test("theme toggle overrides the system theme and persists", async ({ page }, info) => {
    await page.goto(BASE);
    const next = info.project.name === "dark" ? "light" : "dark";
    await page.click("#theme");
    await expect(page.locator("html")).toHaveAttribute("data-theme", next);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", next);
  });

  test("has no WCAG A/AA violations", async ({ page }) => {
    await page.goto(BASE);
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await axe(page)).toEqual([]);
  });
});

test.describe("docs", () => {
  for (const path of DOCS) {
    test(`${path} has no WCAG A/AA violations`, async ({ page }) => {
      await page.goto(BASE + path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      // Diagrams render client side and re-render when the theme applies; axe must not run
      // against a half-themed SVG.
      for (const d of await page.locator("pre.mermaid").all())
        await expect(d).toHaveAttribute("data-processed", "true");
      await page.waitForTimeout(500);
      expect(await axe(page)).toEqual([]);
    });
  }

  test("search finds the spec", async ({ page }) => {
    await page.goto(`${BASE}docs/quick-start/`);
    await page
      .getByRole("button", { name: /search/i })
      .first()
      .click();
    await page.keyboard.type("receipts");
    await expect(page.locator(".pagefind-ui__result").first()).toBeVisible({ timeout: 10_000 });
  });
});
