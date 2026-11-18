import { test, expect, SEED } from "./fixtures";

const ownedByA = SEED.entries.filter((e) => e.creator === SEED.wallets.A.address).map((e) => e.programName);

test.describe("My Programs (T-088, F-05)", () => {
  test("signed out: prompt opens the sign-in dialog", async ({ page }) => {
    await page.goto("/programs");
    await expect(page.getByText(/sign in with a solana wallet to see the programs/i)).toBeVisible();
    await page.getByRole("main").getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("dialog", { name: "Sign in" })).toBeVisible();
  });

  test("wallet A sees exactly its two programs (authority resolved on the server)", async ({ page, signedIn }) => {
    expect(signedIn.address).toBe(SEED.wallets.A.address);
    expect(ownedByA).toHaveLength(2);

    const programRequests: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/programs")) programRequests.push(r.url());
    });

    await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "My Programs" }).click();
    await expect(page.getByRole("heading", { name: "My Programs" })).toBeVisible();
    const rows = page.getByRole("main").locator("tbody tr");
    await expect(rows).toHaveCount(2);
    for (const name of ownedByA) await expect(page.getByText(name, { exact: true })).toBeVisible();
    // The client never sends an authority for this view.
    expect(programRequests.filter((u) => u.includes("authority="))).toEqual([]);
  });

  test("profile lists the same programs under the linked identities", async ({ page, signedIn }) => {
    expect(signedIn.address).toBeTruthy();
    await page.getByRole("button", { name: /account menu/i }).click();
    await page.getByRole("menuitem", { name: "Profile" }).click();
    const list = page.getByRole("list", { name: "Your programs" });
    await expect(list.getByRole("listitem")).toHaveCount(2);
    for (const name of ownedByA) await expect(list.getByText(name, { exact: true })).toBeVisible();
  });
});

test.describe("My Programs for a wallet with no programs (T-088)", () => {
  test.use({ walletSeedByte: SEED.wallets.Stranger.seedByte });

  test("second wallet sees none, with a clear empty state", async ({ page, signedIn }) => {
    expect(signedIn.address).toBe(SEED.wallets.Stranger.address);
    await page.goto("/programs");
    await expect(page.getByText(/no programs registered by your linked wallet yet/i)).toBeVisible();
    await expect(page.getByRole("main").locator("tbody tr")).toHaveCount(0);
  });
});

test.describe("Activity (T-088)", () => {
  test("shows seeded entries in last-updated order, without claiming live events", async ({ page, seededRegistry }) => {
    await page.goto("/");
    await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Activity" }).click();
    const items = page.getByRole("list", { name: "Recent registry activity" }).getByRole("listitem");
    await expect(items).toHaveCount(seededRegistry.length);

    const expected = [...seededRegistry].sort((a, b) => b.lastUpdated - a.lastUpdated).map((e) => e.programName);
    const shown = await items.locator("p.truncate").allTextContents();
    expect(shown).toEqual(expected);
    await expect(page.getByText(/live registration/i)).toHaveCount(0);
    await expect(page.getByText(/not a live event stream/i)).toBeVisible();
  });
});
