import { randomBytes } from "node:crypto";
import { test, expect, SEED } from "./fixtures";
import { buildSigned, postSolanaCallback } from "./support/siws";
import { APP_URL } from "./support/env";
import { linkStatement } from "../lib/siws/format";

/**
 * T-087: server-side SIWS rules against the REAL test database, through the real Auth.js callback.
 * These are server behaviours (no UI), so they are asserted over HTTP (Agent.md 18.2 allows it for
 * non-user-facing rules); the friendly UI message for rate limiting is asserted by clicking.
 */
const A = SEED.wallets.A.seedByte;

test.describe("SIWS verification on the real DB (T-087, F-08/F-09)", () => {
  test.beforeEach(({ logGuard }) => {
    // Every rejected attempt makes Auth.js log CredentialsSignin; that is the expected signal.
    logGuard.allow(/CredentialsSignin|errors\.authjs\.dev#credentialssignin/i);
  });

  test("valid message signs in and creates one user + one identity", async ({ request, db }) => {
    const s = await buildSigned(request, A);
    expect(await postSolanaCallback(request, s.message, s.signature)).toBe(true);
    expect(await db.identity.count({ where: { provider: "solana", providerAccountId: s.address } })).toBe(1);
    expect((await db.walletNonce.findUniqueOrThrow({ where: { nonce: s.nonce } })).usedAt).not.toBeNull();
  });

  test("replay of a used message is rejected", async ({ request, playwright, db }) => {
    const s = await buildSigned(request, A);
    expect(await postSolanaCallback(request, s.message, s.signature)).toBe(true);
    const other = await playwright.request.newContext({ baseURL: APP_URL });
    expect(await postSolanaCallback(other, s.message, s.signature)).toBe(false);
    await other.dispose();
    expect(await db.user.count()).toBe(1);
  });

  test("message for another domain is rejected, even when the Host header claims that domain", async ({ request, db }) => {
    const s = await buildSigned(request, A, { domain: "evil.example", uri: "https://evil.example" });
    // The old code took the expected domain from Host/Origin; now it comes from AUTH_URL.
    expect(
      await postSolanaCallback(request, s.message, s.signature, { host: "evil.example", origin: "https://evil.example" }),
    ).toBe(false);
    expect(await postSolanaCallback(request, s.message, s.signature)).toBe(false);
    expect(await db.user.count()).toBe(0);
  });

  test("expired message is rejected", async ({ request, db }) => {
    const s = await buildSigned(request, A, { expirationTime: new Date(Date.now() - 60_000).toISOString() });
    expect(await postSolanaCallback(request, s.message, s.signature)).toBe(false);
    expect(await db.user.count()).toBe(0);
  });

  test("bad signature is rejected", async ({ request, db }) => {
    const s = await buildSigned(request, A, {}, SEED.wallets.B.seedByte);
    expect(await postSolanaCallback(request, s.message, s.signature)).toBe(false);
    expect(await db.user.count()).toBe(0);
  });

  test("unknown nonce is rejected", async ({ request, db }) => {
    const s = await buildSigned(request, A, { nonce: randomBytes(16).toString("hex") });
    expect(await postSolanaCallback(request, s.message, s.signature)).toBe(false);
    expect(await db.user.count()).toBe(0);
  });

  test("a message signed for one browser does not sign in another one", async ({ request, playwright, db }) => {
    const s = await buildSigned(request, A);
    const other = await playwright.request.newContext({ baseURL: APP_URL });
    expect(await postSolanaCallback(other, s.message, s.signature)).toBe(false);
    await other.dispose();
    expect(await db.user.count()).toBe(0);
  });

  test("a signature made to link a wallet does not sign in", async ({ request, db }) => {
    const s = await buildSigned(request, A, { statement: linkStatement("usr_1") });
    expect(await postSolanaCallback(request, s.message, s.signature)).toBe(false);
    expect(await db.user.count()).toBe(0);
  });

  test("sign-in attempts are limited per client", async ({ request, logGuard }) => {
    logGuard.allow(/429|MissingCSRF/); // the attempts below carry no CSRF token
    const attempt = () => request.post("/api/auth/callback/solana", { form: { message: "x", signature: "x" } });
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) statuses.push((await attempt()).status());
    expect(statuses.at(-1)).toBe(429);
  });

  test("8 concurrent uses of one signed message: exactly one succeeds", async ({ request, playwright, db }) => {
    const s = await buildSigned(request, A);
    const contexts = await Promise.all(
      Array.from({ length: 8 }, async () =>
        playwright.request.newContext({ baseURL: APP_URL, storageState: await request.storageState() }),
      ),
    );
    const results = await Promise.all(contexts.map((c) => postSolanaCallback(c, s.message, s.signature)));
    await Promise.all(contexts.map((c) => c.dispose()));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await db.user.count()).toBe(1);
    expect(await db.identity.count()).toBe(1);
  });
});

test.describe("rate limiting (T-087)", () => {
  test("after the nonce limit the dialog shows a friendly message", async ({ page, context, fakeWallet, logGuard }) => {
    logGuard.allow(/429 .*\/api\/auth\/nonce|status of 429/);
    // TRUST_PROXY=1 in the E2E env: this scenario gets its own client IP, so others are unaffected.
    await context.setExtraHTTPHeaders({ "x-forwarded-for": "203.0.113.77" });
    let last = 200;
    for (let i = 0; i < 40 && last !== 429; i++) {
      last = (await context.request.get("/api/auth/nonce")).status();
    }
    expect(last).toBe(429);

    await page.goto("/");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Sign in" });
    await dialog.getByRole("button", { name: /phantom/i }).click();
    await expect(dialog.getByRole("alert")).toHaveText(/too many sign-in attempts/i);
    await expect(page.getByRole("button", { name: /account menu/i })).toHaveCount(0);
    expect(fakeWallet.address).toBeTruthy();
  });
});
