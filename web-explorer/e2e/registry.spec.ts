import { test, expect } from "./fixtures";

test.describe("registry data states (T-082)", () => {
  test("seeded RPC: every IDL-encoded entry is decoded and shown as live data", async ({ page, seededRegistry }) => {
    await page.goto("/");
    for (const entry of seededRegistry) {
      await expect(page.getByText(entry.programName, { exact: true }).first()).toBeVisible();
    }
    await expect(page.getByText("Devnet Live")).toBeVisible();
    await expect(page.getByRole("status", { name: /demo mode banner/i })).toHaveCount(0);
  });

  test("corrupt account: good rows stay, notice says one entry could not be read", async ({ page, mockRpc, seededRegistry }) => {
    await mockRpc.setMode("corrupt");
    await page.goto("/");
    await expect(page.getByText("1 entry could not be read")).toBeVisible();
    for (const entry of seededRegistry) {
      await expect(page.getByText(entry.programName, { exact: true }).first()).toBeVisible();
    }
    await expect(page.getByRole("status", { name: /demo mode banner/i })).toHaveCount(0);
  });

  test("RPC down: demo banner says RPC unreachable", async ({ page, mockRpc, logGuard }) => {
    // The RPC connection is reset on purpose; the resulting network errors are expected here.
    logGuard.allow(/503 .*\/api\/programs|Failed to load resource|ERR_CONNECTION|ERR_EMPTY_RESPONSE|fetch failed|other side closed|ECONNRESET|socket hang up/i);
    await mockRpc.setMode("down");
    await page.goto("/");
    const banner = page.getByRole("status", { name: /demo mode banner/i });
    await expect(banner).toBeVisible({ timeout: 30_000 });
    await expect(banner).toContainText("RPC unreachable");
    await expect(banner).toContainText(/not real on-chain data/i);
  });
});
