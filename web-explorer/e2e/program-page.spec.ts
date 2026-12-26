import { test, expect, SEED } from "./fixtures";
import { byName } from "./pages";

const url = (name: string) => `/program/${byName(name).programId}`;
const NOT_FOUND = /status of 404|404 .*\/program\//;

test.describe("program page", () => {
  test("every list leads to it", async ({ page }) => {
    for (const path of ["/", "/explorer", "/activity"]) {
      await page.goto(path);
      await page.getByRole("main").getByRole("link", { name: "Long Description", exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${url("Long Description")}$`));
      await expect(page.getByRole("heading", { level: 1, name: "Long Description" })).toBeVisible();
    }
  });

  test("shows and copies the whole address", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const { programId } = byName("Token Vault");
    await page.goto(url("Token Vault"));
    await expect(page.getByRole("main").getByText(programId).first()).toBeAttached();
    await page.getByRole("button", { name: "Copy program ID" }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(programId);
    await expect(page.getByRole("link", { name: "Open in Solana Explorer" })).toHaveAttribute("href", new RegExp(`^https://explorer\\.solana\\.com/address/${programId}`));
  });

  const CASES = [
    { name: "Token Vault", verdict: "Registered by the wallet that controls it", facts: { "Program exists": "Yes", "Can still be changed": "Yes" } },
    { name: "Escrow Swap", verdict: "Registered by a wallet that does not control it", facts: { "Same wallet controls the program": /^No/ } },
    { name: "<img src=x onerror=alert(1)>", facts: { "Program exists": "Yes", "Can still be changed": /^No/ } },
    { name: "Ünïcödé 程序 🚀", facts: { "Program exists": /^No/ } },
    { name: "ABCDEFGHIJKLMNOPQRSTUVWXYZ012345", facts: { "Program exists": /^No/ } },
  ];
  for (const { name, verdict, facts } of CASES) {
    test(`says what the network says about ${name}`, async ({ page }) => {
      await page.goto(url(name));
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
      if (verdict) await expect(page.getByRole("heading", { name: verdict })).toBeVisible();
      else await expect(page.getByText("Registered by the wallet that controls it")).toHaveCount(0);
      const network = page.getByRole("region", { name: "What the network says" });
      for (const [term, value] of Object.entries(facts)) {
        await expect(network.locator("dl > div").filter({ hasText: term }).locator("dd")).toHaveText(value);
      }
      await expect(page.locator('img[src="x"]')).toHaveCount(0);
    });
  }

  test("what cannot be read is unknown, never yes or no", async ({ page, mockRpc }) => {
    await mockRpc.setMode("no-programs");
    await page.goto(url("Token Vault"));
    const network = page.getByRole("region", { name: "What the network says" });
    for (const term of ["Program exists", "Can still be changed", "Same wallet controls the program"]) {
      await expect(network.locator("dl > div").filter({ hasText: term }).locator("dd")).toHaveText("Unknown");
    }
    await expect(page.getByText("Registered by the wallet that controls it")).toHaveCount(0);
  });

  test("network down: the last good entry stays, with its time", async ({ page, mockRpc }) => {
    await page.goto(url("Token Vault"));
    await mockRpc.setMode("down");
    await page.reload();
    const notice = page.getByRole("status").filter({ hasText: "does not answer right now" });
    await expect(notice.locator("time")).toHaveAttribute("datetime", /^\d{4}-/);
    await expect(page.getByRole("heading", { level: 1, name: "Token Vault" })).toBeVisible();
    await expect(page.getByText("Registered by the wallet that controls it")).toHaveCount(0);
  });

  test("a bad or unknown ID is a real 404, and never asks the network for the account", async ({ page, mockRpc, logGuard }) => {
    logGuard.allow(NOT_FOUND);
    await mockRpc.stats(true);
    for (const id of ["nope", "11111111111111111111111111111111", SEED.wallets.A.address, "%3Cscript%3E"]) {
      const res = await page.goto(`/program/${id}`);
      expect(res?.status(), id).toBe(404);
      await expect(page.getByRole("heading", { level: 1, name: "Program not found" })).toBeVisible();
      expect((await page.request.get(`/program/${id}/opengraph-image`)).status(), id).toBe(404);
    }
    expect((await mockRpc.stats()).byMethod.getMultipleAccounts ?? 0).toBe(0);
  });

  test("many requests for a share image do not slow down the site", async ({ request }) => {
    const image = `${url("Token Vault")}/opengraph-image`;
    const flood = Promise.all(Array.from({ length: 80 }, (_, i) => request.get(`${image}?again=${i}`)));
    const start = Date.now();
    expect((await request.get("/api/health")).status()).toBe(200);
    // Before images were kept, this took more than two seconds.
    expect(Date.now() - start).toBeLessThan(1000);
    for (const answer of await flood) expect(answer.headers()["content-type"]).toBe("image/png");
  });

  test("title, canonical, preview and structured data are about this program", async ({ page, request }) => {
    const name = "<img src=x onerror=alert(1)>";
    await page.goto(url(name));
    const address = `https://explorer.e2e.test${url(name)}`;
    expect(await page.title()).toContain(name);
    await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute("href", address);
    await expect(page.locator('head meta[property="og:url"]')).toHaveAttribute("content", address);
    const image = await page.locator('head meta[property="og:image"]').getAttribute("content");
    expect(image).toContain(url(name));
    const picture = await request.get(new URL(image ?? "").pathname);
    expect(picture.status()).toBe(200);
    expect(picture.headers()["content-type"]).toBe("image/png");
    const data = await page.locator('script[type="application/ld+json"]').textContent();
    expect(data).not.toContain("<");
    expect(JSON.stringify(JSON.parse(data ?? ""))).toContain(byName(name).programId);
  });
});
