import path from "node:path";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { WEB_ROOT } from "./support/env";

/**
 * Visual evidence (Agent.md 18.7): dark/light x desktop 1280 / mobile 390.
 * Files land in test-results/screens/. The ones to keep are copied to docs/release/screens/ by hand. These scenarios assert only that the
 * page rendered; judging the design is the human's job.
 */
const OUT = path.resolve(WEB_ROOT, "test-results", "screens");
const VARIANTS = [
  { scheme: "dark", width: 1280, height: 800, tag: "dark-desktop" },
  { scheme: "light", width: 1280, height: 800, tag: "light-desktop" },
  { scheme: "dark", width: 390, height: 844, tag: "dark-mobile" },
  { scheme: "light", width: 390, height: 844, tag: "light-mobile" },
] as const;

async function shoot(page: Page, name: string, prepare: () => Promise<void>) {
  for (const v of VARIANTS) {
    await page.emulateMedia({ colorScheme: v.scheme, reducedMotion: "reduce" });
    await page.setViewportSize({ width: v.width, height: v.height });
    await prepare();
    await page.screenshot({ path: path.join(OUT, `${name}-${v.tag}.png`), fullPage: false });
  }
}

test.describe("screenshots", () => {
  // Each scenario takes many full-page screenshots before its sign-in step.
  test.describe.configure({ timeout: 240_000 });

  test("T-086 sign-in: signed-out home, dialog, signed-in account menu", async ({ page, fakeWallet, seededRegistry }) => {
    await shoot(page, "t086-home-signed-out", async () => {
      await page.goto("/");
      await expect(page.getByText(seededRegistry[0].programName).first()).toBeVisible();
    });
    await shoot(page, "t086-sign-in-dialog", async () => {
      await page.goto("/");
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page.getByRole("dialog", { name: "Sign in" })).toBeVisible();
    });

    await page.goto("/");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("dialog", { name: "Sign in" }).getByRole("button", { name: /phantom/i }).click();
    await expect(page.getByRole("button", { name: /account menu/i })).toBeVisible();
    expect(fakeWallet.address).toBeTruthy();

    await shoot(page, "t086-account-menu", async () => {
      await page.goto("/");
      await page.getByRole("button", { name: /account menu/i }).click();
      await expect(page.getByRole("menu", { name: "Account" })).toBeVisible();
    });
  });

  test("T-089 profile with two linked wallets", async ({ page, signedIn, fakeWallet }) => {
    expect(signedIn.address).toBeTruthy();
    await page.goto("/profile");
    await fakeWallet.switchTo(2);
    await page.getByRole("button", { name: "Link Phantom wallet" }).click();
    await expect(page.getByRole("list", { name: "Linked sign-in methods" }).getByRole("listitem")).toHaveCount(2);
    await shoot(page, "t089-profile-linked", async () => {
      await page.goto("/profile");
      await expect(page.getByRole("list", { name: "Linked sign-in methods" }).getByRole("listitem")).toHaveCount(2);
    });
  });

  test("T-088 pages: My Programs, Activity, Profile (signed in as wallet A)", async ({ page, signedIn }) => {
    expect(signedIn.address).toBeTruthy();
    await shoot(page, "t088-my-programs", async () => {
      await page.goto("/programs");
      await expect(page.getByRole("heading", { name: "My Programs" })).toBeVisible();
    });
    await shoot(page, "t088-activity", async () => {
      await page.goto("/activity");
      await expect(page.getByRole("heading", { name: "Recent activity" })).toBeVisible();
    });
    await shoot(page, "t088-profile", async () => {
      await page.goto("/profile");
      await expect(page.getByRole("list", { name: "Your programs" })).toBeVisible();
    });
  });
});
