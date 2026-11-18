import { test, expect, SEED } from "./fixtures";
import { signInViaApi } from "./support/siws";
import { APP_URL } from "./support/env";

const host = new URL(APP_URL).hostname;

test.describe("session guard (T-085, F-07)", () => {
  test("no cookie: /profile redirects home and the notice is visible", async ({ page }) => {
    await page.goto("/profile");
    await expect(page).toHaveURL(/\/\?auth_required=true$/);
    await expect(page.getByRole("alert").filter({ hasText: /please sign in to view that page/i })).toBeVisible();
  });

  test("junk session cookie: /profile redirects home with the notice", async ({ page, context, logGuard }) => {
    // Auth.js logs the undecodable token; that log line is the expected signal here.
    logGuard.allow(/JWTSessionError|errors\.authjs\.dev#jwtsessionerror|Invalid Compact JWE/i);
    await context.addCookies([{ name: "authjs.session-token", value: "junk", domain: host, path: "/" }]);
    await page.goto("/profile");
    await expect(page).toHaveURL(/\/\?auth_required=true$/);
    await expect(page.getByRole("alert").filter({ hasText: /please sign in/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Developer Profile & Identities" })).toHaveCount(0);
  });

  test("valid session (real DB): /profile renders the signed-in profile", async ({ page, db }) => {
    const { address } = await signInViaApi(page.context().request, SEED.wallets.A.seedByte);

    // Real test DB: the callback created exactly one user + one solana identity and consumed the nonce.
    expect(await db.user.count()).toBe(1);
    const identity = await db.identity.findFirstOrThrow();
    expect(identity).toMatchObject({ provider: "solana", providerAccountId: address });
    expect(await db.walletNonce.count({ where: { usedAt: { not: null } } })).toBe(1);

    await page.goto("/profile");
    await expect(page).toHaveURL(/\/profile$/);
    await expect(page.getByRole("heading", { name: "Developer Profile & Identities" })).toBeVisible();
    await expect(page.getByText(`${address.slice(0, 4)}…${address.slice(-4)}`).first()).toBeVisible();
  });
});
