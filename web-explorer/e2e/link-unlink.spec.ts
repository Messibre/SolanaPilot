import { test, expect, SEED } from "./fixtures";
import { buildSigned, signInViaApi } from "./support/siws";
import { APP_URL } from "./support/env";
import { linkStatement } from "../lib/siws/format";

const headers = { origin: APP_URL };

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

test.describe("link and unlink through the Profile UI (T-089)", () => {
  test("wallet-first user links a second wallet, unlinks it, and cannot unlink the last one", async ({
    page,
    signedIn,
    fakeWallet,
    db,
    logGuard,
  }) => {
    // The refused unlink of the last identity is answered with 409 on purpose.
    logGuard.allow(/409 .*\/api\/account\/unlink|status of 409/);
    await page.getByRole("button", { name: /account menu/i }).click();
    await page.getByRole("menuitem", { name: "Profile" }).click();
    const list = page.getByRole("list", { name: "Linked sign-in methods" });
    await expect(list.getByRole("listitem")).toHaveCount(1);

    // The user switches account inside the wallet, then links it.
    const second = await fakeWallet.switchTo(SEED.wallets.B.seedByte);
    await page.getByRole("button", { name: "Link Phantom wallet" }).click();
    await expect(page.getByRole("status").filter({ hasText: `Linked wallet ${short(second)}` })).toBeVisible();
    await expect(list.getByRole("listitem")).toHaveCount(2);

    // Real DB: both identities belong to the same user (no new user created).
    const rows = await db.identity.findMany({ where: { provider: "solana" } });
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((r) => r.userId)).size).toBe(1);

    // Wallet B owns programs too, so the server-rendered program list grows.
    await expect(page.getByRole("list", { name: "Your programs" }).getByRole("listitem")).toHaveCount(4);

    await page.getByRole("button", { name: `Unlink solana ${short(second)}` }).click();
    await expect(page.getByRole("status").filter({ hasText: `Unlinked ${short(second)}` })).toBeVisible();
    await expect(list.getByRole("listitem")).toHaveCount(1);

    await page.getByRole("button", { name: `Unlink solana ${short(signedIn.address)}` }).click();
    await expect(page.getByRole("alert").filter({ hasText: /can't unlink your only sign-in method/i })).toBeVisible();
    await expect(list.getByRole("listitem")).toHaveCount(1);
    expect(await db.identity.count()).toBe(1);
  });
});

test.describe("account rules on the real DB (T-089, F-12)", () => {
  test("two concurrent unlinks of a two-identity user leave exactly one identity", async ({ request, db }) => {
    await signInViaApi(request, SEED.wallets.A.seedByte);
    const user = await db.user.findFirstOrThrow();
    await db.identity.create({ data: { provider: "github", providerAccountId: "gh_e2e_1", userId: user.id } });
    const identities = await db.identity.findMany({ where: { userId: user.id } });
    expect(identities).toHaveLength(2);

    const results = await Promise.all(
      identities.map((i) =>
        request.post("/api/account/unlink", { headers, data: { provider: i.provider, providerAccountId: i.providerAccountId } }),
      ),
    );
    const statuses = results.map((r) => r.status()).sort();
    // The second is refused as the last sign-in method, or, when the first one ended this very session, as signed out.
    expect(statuses[0]).toBe(200);
    expect([401, 409]).toContain(statuses[1]);
    expect(await db.identity.count({ where: { userId: user.id } })).toBe(1);
  });

  test("linking a wallet owned by another user returns 409", async ({ request, playwright, db, logGuard }) => {
    logGuard.allow(/409/);
    // User B signs in first and owns wallet B.
    const other = await playwright.request.newContext({ baseURL: APP_URL });
    await signInViaApi(other, SEED.wallets.B.seedByte);
    await other.dispose();

    // User A tries to link wallet B (with a valid signature by B).
    await signInViaApi(request, SEED.wallets.A.seedByte);
    const me = await db.identity.findFirstOrThrow({ where: { providerAccountId: SEED.wallets.A.address } });
    const s = await buildSigned(request, SEED.wallets.B.seedByte, { statement: linkStatement(me.userId) });
    const res = await request.post("/api/account/link", {
      headers,
      data: { provider: "solana", message: s.message, signature: s.signature },
    });
    expect(res.status()).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe("conflict");
    expect(await db.user.count()).toBe(2);
    const owner = await db.identity.findFirstOrThrow({ where: { providerAccountId: SEED.wallets.B.address } });
    const userA = await db.identity.findFirstOrThrow({ where: { providerAccountId: SEED.wallets.A.address } });
    expect(owner.userId).not.toBe(userA.userId);
  });

  test("a sign-in signature, or one for another account, does not link a wallet", async ({ request, db }) => {
    await signInViaApi(request, SEED.wallets.A.seedByte);
    for (const statement of [undefined, linkStatement("somebody-else")]) {
      const s = await buildSigned(request, SEED.wallets.B.seedByte, statement ? { statement } : {});
      const res = await request.post("/api/account/link", {
        headers,
        data: { provider: "solana", message: s.message, signature: s.signature },
      });
      expect(res.status()).toBe(400);
    }
    expect(await db.identity.count()).toBe(1);
  });

  test("other sites cannot change an account", async ({ request, db }) => {
    await signInViaApi(request, SEED.wallets.A.seedByte);
    for (const path of ["link", "link/github", "unlink"]) {
      const res = await request.post(`/api/account/${path}`, { headers: { origin: "https://evil.example" }, data: {} });
      expect(res.status()).toBe(403);
    }
    expect(await db.identity.count()).toBe(1);
  });

  test("unlinking a sign-in method ends the sessions that used it", async ({ request, db }) => {
    await signInViaApi(request, SEED.wallets.A.seedByte);
    const wallet = await db.identity.findFirstOrThrow();
    await db.identity.create({ data: { provider: "github", providerAccountId: "gh_e2e_2", userId: wallet.userId } });
    const res = await request.post("/api/account/unlink", {
      headers,
      data: { provider: "solana", providerAccountId: wallet.providerAccountId },
    });
    expect(await res.json()).toEqual({ success: true, signedOut: true });
    expect((await request.get("/api/account/identities")).status()).toBe(401);
  });
});
