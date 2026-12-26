import { test, expect } from "./fixtures";
import { deployTestSchema, wipeTestSchema } from "./support/global-setup";

/**
 * T-081 / F-06. /api/ready is public, so it says only ready or not ready. The answer is
 * reused for 10 seconds, so these scenarios wait for the next one.
 * The schema is created with the real `npm run db:deploy` (committed migrations).
 */
const WAIT = { timeout: 25_000, intervals: [1_000] };

test.describe("database migrations and readiness (T-081)", () => {
  test("a database without tables is not ready, and the public answer does not say why", async ({ request, logGuard }) => {
    // The app logs the failing readiness query; that is the behaviour under test.
    logGuard.allow(/users.*does not exist|42P01|P2021|prisma:error|Invalid `|\[ready\] not ready/i);
    await wipeTestSchema();
    try {
      await expect.poll(async () => (await request.get("/api/ready")).status(), WAIT).toBe(503);
      expect(await (await request.get("/api/ready")).json()).toEqual({ status: "not_ready" });
    } finally {
      deployTestSchema();
    }
  });

  test("the committed migrations make it ready", async ({ request, db, logGuard }) => {
    logGuard.allow(/\[ready\] not ready/i);
    await expect.poll(async () => (await request.get("/api/ready")).status(), WAIT).toBe(200);
    expect(await (await request.get("/api/ready")).json()).toEqual({ status: "ready" });
    // The migrated schema is the one Prisma expects.
    expect(await db.user.count()).toBe(0);
  });

  test("many requests cause at most one RPC read, and there is no POST", async ({ request, mockRpc }) => {
    await mockRpc.stats(true);
    await Promise.all(Array.from({ length: 20 }, () => request.get("/api/ready")));
    expect((await mockRpc.stats()).rpcCalls).toBeLessThanOrEqual(2); // genesis hash + accounts
    expect((await request.post("/api/ready", { data: { ping: "x" } })).status()).toBe(405);
  });
});
