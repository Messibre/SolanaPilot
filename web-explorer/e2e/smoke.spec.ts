import { test, expect } from "./fixtures";

test.describe("harness smoke", () => {
  test("home page loads and lists seeded programs", async ({ page, seededRegistry }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /registry explorer/i })).toBeVisible();

    // Every seeded (IDL-encoded) entry is shown, and the page is not in demo mode.
    for (const entry of seededRegistry) {
      await expect(page.getByText(entry.programName, { exact: true }).first()).toBeVisible();
    }
    await expect(page.getByText(/demo data/i)).toHaveCount(0);

    // A program name containing HTML renders as text, never as markup.
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
  });

  test("test database starts empty: scenario A writes a row", async ({ db }) => {
    await db.user.create({ data: {} });
    expect(await db.user.count()).toBe(1);
  });

  test("test database starts empty: scenario B sees no leftover rows", async ({ db }) => {
    expect(await db.user.count()).toBe(0);
    expect(await db.identity.count()).toBe(0);
    expect(await db.walletNonce.count()).toBe(0);
  });
});
