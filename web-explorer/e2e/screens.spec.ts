import { rmSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { test, expect, SEED } from "./fixtures";
import { byName, EXPECTED_404, PAGES, THEMES, WIDTHS } from "./pages";
import { WEB_ROOT } from "./support/env";
import { startOfflineApp } from "./support/offline-app";

/**
 * Pictures of every page and state (Agent.md 18.7) at 360, 768 and 1440 px, light and dark, whole page, in
 * test-results/screens/. They only prove that the state was there; a person judges the design.
 */
const OUT = path.resolve(WEB_ROOT, "test-results", "screens");

/** Themes and sizes change on the open page. */
async function shoot(page: Page, name: string, options: { isFullPage?: boolean } = {}) {
  for (const width of WIDTHS) {
    for (const colorScheme of THEMES) {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      const height = width === 360 ? 740 : 900;
      await page.setViewportSize({ width, height });
      if (options.isFullPage ?? true) {
        // A window as high as the page: the bar at the bottom of a phone is then at the end and hides nothing.
        const all = await page.evaluate(() => document.documentElement.scrollHeight);
        await page.setViewportSize({ width, height: Math.max(all, height) });
      }
      // The bars are drawn again two frames after the window changed.
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      await page.screenshot({ path: path.join(OUT, `${name}-${width}-${colorScheme}.png`) });
    }
  }
}

test.describe("screenshots", () => {
  test.describe.configure({ timeout: 240_000 });
  test.beforeAll(() => rmSync(OUT, { recursive: true, force: true }));

  test("public pages", async ({ page, logGuard }) => {
    logGuard.allow(EXPECTED_404);
    for (const p of PAGES.filter((x) => x.path !== "/profile" && x.path !== "/programs")) {
      await page.goto(p.path);
      await expect(p.ready(page)).toBeVisible();
      await shoot(page, p.name);
    }
  });

  test("states of the program page", async ({ page, mockRpc, logGuard }) => {
    logGuard.allow(/could not be read/);
    for (const [name, state] of [
      ["<img src=x onerror=alert(1)>", "final"],
      ["Ünïcödé 程序 🚀", "missing"],
      ["Long Description", "long"],
    ] as const) {
      await page.goto(`/program/${byName(name).programId}`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
      await shoot(page, `program-${state}`);
    }
    await mockRpc.setMode("no-programs");
    await page.goto(`/program/${byName("Token Vault").programId}`);
    await expect(page.getByRole("heading", { name: "The network does not answer right now" })).toBeVisible();
    await shoot(page, "program-unknown");
  });

  test("registry empty, old, and never read", async ({ page, mockRpc, logGuard }) => {
    logGuard.allow(/registry\] .*rpc_unreachable/);
    await page.goto("/explorer");
    await mockRpc.setMode("down");
    for (const [name, url] of [["home", "/"], ["explorer", "/explorer"], ["program", `/program/${SEED.entries[0].programId}`]] as const) {
      await page.goto(url);
      await expect(page.getByText("does not answer right now").first()).toBeVisible();
      await shoot(page, `${name}-stale`);
    }
    await mockRpc.setMode("ok");
    await mockRpc.seed([]);
    for (const name of ["home", "explorer", "activity"]) {
      await page.goto(name === "home" ? "/" : `/${name}`);
      await expect(page.getByText(/no program is registered/i).first()).toBeVisible();
      await shoot(page, `${name}-empty`);
    }
  });

  test("the network was never there", async ({ page }) => {
    const app = await startOfflineApp();
    try {
      for (const [name, url] of [["home", "/"], ["explorer", "/explorer"], ["activity", "/activity"], ["program", `/program/${SEED.entries[0].programId}`]] as const) {
        await page.goto(app.url + url);
        await expect(page.getByText(/The Solana network does not answer/).first()).toBeVisible();
        await shoot(page, `${name}-down`);
      }
    } finally {
      app.stop();
    }
  });

  test("loading", async ({ page, mockRpc }) => {
    await mockRpc.setMode("slow");
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/explorer", { waitUntil: "commit" });
    await expect(page.getByText("Reading the registry from the network…")).toBeVisible();
    await page.screenshot({ path: path.join(OUT, "explorer-loading-360-light.png") });
  });

  test("signed out: sign-in dialog, notice, My Programs", async ({ page }) => {
    await page.goto("/profile");
    await expect(page.getByRole("alert").filter({ hasText: "Please sign in" })).toBeVisible();
    await shoot(page, "home-notice", { isFullPage: false });
    await page.goto("/programs");
    await expect(page.getByRole("heading", { name: "You are not signed in" })).toBeVisible();
    await shoot(page, "my-programs-signed-out");
    await page.getByRole("main").getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("dialog", { name: "Sign in" })).toBeVisible();
    await shoot(page, "dialog", { isFullPage: false });
  });

  test("signed in: My Programs, profile, account menu", async ({ page, signedIn, fakeWallet }) => {
    expect(signedIn.address).toBeTruthy();
    await page.goto("/programs");
    await expect(page.getByRole("table", { name: "Your programs" })).toBeVisible();
    await shoot(page, "my-programs");
    await page.goto("/profile");
    await fakeWallet.switchTo(SEED.wallets.B.seedByte);
    await page.getByRole("button", { name: "Link Phantom wallet" }).click();
    await expect(page.getByRole("list", { name: "Linked sign-in methods" }).getByRole("listitem")).toHaveCount(2);
    await shoot(page, "profile");
    await page.getByRole("button", { name: /account menu/i }).click();
    await expect(page.getByRole("menu", { name: "Account" })).toBeVisible();
    await shoot(page, "account-menu", { isFullPage: false });
  });
});

test.describe("screenshots of a wallet without programs", () => {
  test.use({ walletSeedByte: SEED.wallets.Stranger.seedByte });
  test("My Programs, empty", async ({ page, signedIn }) => {
    expect(signedIn.address).toBeTruthy();
    await page.goto("/programs");
    await expect(page.getByRole("heading", { name: /no programs registered/i })).toBeVisible();
    await shoot(page, "my-programs-empty");
  });
});
