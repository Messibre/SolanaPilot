import type { Locator } from "@playwright/test";
import { test, expect } from "./fixtures";

/** On screen = some part of the box is inside the viewport (Playwright's toBeVisible ignores transforms). */
async function onScreen(locator: Locator): Promise<boolean> {
  const box = await locator.boundingBox();
  return box !== null && box.y + box.height > 0 && box.x + box.width > 0;
}

test.describe("UI polish (T-091, F-15..F-19)", () => {
  test("skip link is hidden until Tab, then visible and moves focus to main", async ({ page }) => {
    await page.goto("/");
    const skip = page.getByRole("link", { name: "Skip to main content" });
    expect(await onScreen(skip)).toBe(false);

    await page.keyboard.press("Tab");
    await expect(skip).toBeFocused();
    expect(await onScreen(skip)).toBe(true);

    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#main-content$/);
    await expect(page.locator("#main-content")).toBeFocused();
    expect(await onScreen(skip)).toBe(false);
  });

  test("version text never starts with vv", async ({ page, seededRegistry }) => {
    await page.goto("/");
    await expect(page.getByText(seededRegistry[0].programName).first()).toBeVisible();
    const table = page.getByRole("table");
    await expect(table.getByText(/\bvv\d/)).toHaveCount(0);
    // The seed has one entry whose on-chain version already starts with "v".
    await expect(table.getByText("v1.2.3", { exact: true })).toBeVisible();
  });

  test("404 page has a main landmark", async ({ page, logGuard }) => {
    logGuard.allow(/404 .*\/nope|status of 404/);
    const res = await page.goto("/nope");
    expect(res?.status()).toBe(404);
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.getByRole("heading", { name: /page not found/i })).toBeVisible();
  });

  test("no console errors on any page off Vercel (analytics not loaded)", async ({ page, signedIn }) => {
    // logGuard (auto) fails this scenario on any console error, page error or failed request.
    expect(signedIn.address).toBeTruthy();
    const analytics: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/_vercel/insights")) analytics.push(r.url());
    });
    for (const path of ["/", "/programs", "/activity", "/profile"]) {
      await page.goto(path);
      await expect(page.getByRole("main")).toBeVisible();
    }
    expect(analytics).toEqual([]);
  });

  test("metadata uses NEXT_PUBLIC_SITE_URL and no placeholder values", async ({ page }) => {
    await page.goto("/");
    const html = await page.content();
    expect(html).not.toContain("solanapilot-dev");
    expect(html).not.toContain("https://solanapilot.dev");
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", /^https:\/\/explorer\.e2e\.test\/?$/);
  });
});
