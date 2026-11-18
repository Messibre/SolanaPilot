import { test, expect } from "./fixtures";
import { deployTestSchema, wipeTestSchema } from "./support/global-setup";

/**
 * T-081 / F-06. /api/ready is an operator endpoint (no UI), so it is asserted over HTTP.
 * The schema is created with the real `npm run db:deploy` (committed migrations).
 */
test.describe("database migrations and readiness (T-081)", () => {
  test("empty DB without deploy -> ready is 503 with a clear reason", async ({ request, logGuard }) => {
    // The app logs the failing readiness query; that is the behaviour under test.
    logGuard.allow(/users.*does not exist|42P01|prisma:error|Invalid `.*\$queryRawUnsafe/i);
    await wipeTestSchema();
    try {
      const res = await request.get("/api/ready");
      expect(res.status()).toBe(503);
      const body = (await res.json()) as { checks: { db: boolean; rpc: boolean }; details: { dbError?: string } };
      expect(body.checks.db).toBe(false);
      expect(body.checks.rpc).toBe(true);
      expect(body.details.dbError).toMatch(/tables are missing.*npm run db:deploy/i);
    } finally {
      deployTestSchema();
    }
  });

  test("fresh empty DB -> db:deploy -> app ready (200)", async ({ request, db }) => {
    await wipeTestSchema();
    deployTestSchema();
    const res = await request.get("/api/ready");
    expect(res.status()).toBe(200);
    expect(await res.json()).toMatchObject({ status: "ready", checks: { env: true, db: true, rpc: true } });
    // The migrated schema is the one Prisma expects.
    expect(await db.user.count()).toBe(0);
  });
});
