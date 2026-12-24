import { test, expect, SEED } from "./fixtures";

const NAMES = SEED.entries.map((e) => e.programName);

test.describe("explorer: the address holds the search", () => {
  test("a search and an order can be shared, and Back returns to them", async ({ page }) => {
    await page.goto("/explorer");
    await page.getByRole("searchbox", { name: "Search programs" }).fill("escrow");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page).toHaveURL(/\/explorer\?search=escrow$/);
    await expect(page.locator("tbody tr")).toHaveCount(1);

    await page.getByRole("combobox", { name: "Sort programs" }).selectOption("name");
    await expect(page).toHaveURL(/search=escrow&sort=name$/);

    await page.goBack();
    await expect(page).toHaveURL(/\/explorer\?search=escrow$/);
    await expect(page.getByRole("combobox", { name: "Sort programs" })).toHaveValue("recent");
    await page.goBack();
    await expect(page.locator("tbody tr")).toHaveCount(NAMES.length);
    await expect(page.getByRole("searchbox")).toHaveValue("");
  });

  test("old links with a search still work", async ({ page }) => {
    await page.goto("/?search=escrow");
    await expect(page).toHaveURL(/\/explorer\?search=escrow$/);
    await expect(page.locator("tbody tr")).toHaveCount(1);
  });

  test("a search is no page for search engines", async ({ page }) => {
    await page.goto("/explorer?search=escrow");
    await expect(page.locator('head meta[name="robots"]')).toHaveAttribute("content", "noindex, follow");
  });

  test("strange values in the address do no harm", async ({ page }) => {
    for (const query of ["page=99999", "page=-1", "sort=evil&page=x", "search=%00%F0%9F%9A%80", "search=a&search=b"]) {
      const res = await page.goto(`/explorer?${query}`);
      expect(res?.status(), query).toBe(200);
      await expect(page.getByRole("heading", { name: "Registry explorer" })).toBeVisible();
    }
  });
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("the search of the home page opens the explorer, and a program opens", async ({ page, logGuard }) => {
    logGuard.allow(/_next\/static\/chunks\//); // Chromium reports scripts that it does not run as blocked
    await page.goto("/");
    await page.getByRole("searchbox", { name: "Search programs" }).fill("escrow");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page).toHaveURL(/\/explorer\?search=escrow/);
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await page.getByRole("link", { name: "Escrow Swap" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Escrow Swap" })).toBeVisible();
    await expect(page.getByText("Registered by a wallet that does not control it")).toBeVisible();
  });
});
