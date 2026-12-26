import { test, expect } from "./fixtures";

/** The RPC connection is reset on purpose. */
const NETWORK_ERRORS = /503 .*\/api\/programs|Failed to load resource|ERR_CONNECTION|ERR_EMPTY_RESPONSE|fetch failed|other side closed|ECONNRESET|socket hang up/i;

test.describe("registry data states (T-082)", () => {
  test("seeded RPC: every IDL-encoded entry is decoded and shown as live data", async ({ page, seededRegistry }) => {
    await page.goto("/");
    for (const entry of seededRegistry) {
      await expect(page.getByText(entry.programName, { exact: true }).first()).toBeVisible();
    }
    await expect(page.getByRole("columnheader", { name: "Registered by" })).toBeVisible();
    await expect(page.getByText("Nobody has checked them")).toBeVisible();
    await expect(page.getByText("does not answer right now")).toHaveCount(0);
  });

  test("corrupt account: good rows stay, notice says one entry could not be read", async ({ page, mockRpc, seededRegistry }) => {
    await mockRpc.setMode("corrupt");
    await page.goto("/");
    await expect(page.getByText("1 entry could not be read")).toBeVisible();
    for (const entry of seededRegistry) {
      await expect(page.getByText(entry.programName, { exact: true }).first()).toBeVisible();
    }
  });

  test("RPC down: the last good registry stays, with its time", async ({ page, mockRpc, seededRegistry, logGuard }) => {
    logGuard.allow(NETWORK_ERRORS);
    await page.goto("/");
    await expect(page.getByText(seededRegistry[0].programName, { exact: true }).first()).toBeVisible();
    await mockRpc.setMode("down");
    await page.reload();
    const notice = page.getByRole("status").filter({ hasText: "does not answer right now" });
    await expect(notice).toBeVisible({ timeout: 30_000 });
    await expect(notice.locator("time")).toHaveAttribute("datetime", /^\d{4}-\d\d-\d\dT/);
    await expect(page.getByText(seededRegistry[0].programName, { exact: true }).first()).toBeVisible();
  });

  test("no data at all: the page says so and shows no program", async ({ page, logGuard }) => {
    logGuard.allow(NETWORK_ERRORS);
    await page.route("**/api/programs?*", (route) =>
      route.fulfill({ status: 503, json: { error: { code: "rpc_unreachable", message: "x" } } }),
    );
    await page.goto("/");
    await expect(page.getByRole("alert").filter({ hasText: "The Solana network does not answer" })).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
  });
});
