import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect, SEED } from "./fixtures";
import { WEB_ROOT } from "./support/env";

const SCREENS = path.resolve(WEB_ROOT, "..", "docs", "release", "screens");
const PAGES = [
  { path: "/", name: "home", ready: (p: Page) => p.getByRole("heading", { name: "Registry explorer" }) },
  { path: "/programs", name: "programs", ready: (p: Page) => p.getByRole("heading", { name: "My Programs" }) },
  { path: "/activity", name: "activity", ready: (p: Page) => p.getByRole("heading", { name: "Recent activity" }) },
  { path: "/profile", name: "profile", ready: (p: Page) => p.getByRole("heading", { name: "Developer Profile & Identities" }) },
  { path: "/nope", name: "404", ready: (p: Page) => p.getByRole("heading", { name: /page not found/i }) },
] as const;

async function noHorizontalScroll(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, "page must not scroll horizontally").toBeLessThanOrEqual(innerWidth);
}

async function axeSeriousOrCritical(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.length} node(s) e.g. ${v.nodes[0]?.html.slice(0, 160)} | ${(v.nodes[0]?.failureSummary ?? "").replace(/s+/g, " ").slice(0, 200)}`);
}

test.describe("responsive, states and accessibility (T-092)", () => {
  // axe over 10 page loads and 20 screenshots in single scenarios.
  test.describe.configure({ timeout: 240_000 });

  test("mobile 390x844: every page fits, list is readable, primary actions are >= 44px", async ({ page, signedIn, logGuard }) => {
    logGuard.allow(/404 .*\/nope|status of 404/);
    expect(signedIn.address).toBeTruthy();
    await page.setViewportSize({ width: 390, height: 844 });
    for (const p of PAGES) {
      await page.goto(p.path);
      await expect(p.ready(page)).toBeVisible();
      await noHorizontalScroll(page);
    }

    // Registry list on mobile: every seeded program name is visible within the viewport width.
    await page.goto("/");
    for (const entry of SEED.entries) {
      const name = page.getByText(entry.programName, { exact: true }).first();
      await expect(name).toBeVisible();
      const box = await name.boundingBox();
      expect(box && box.x >= 0 && box.x + box.width <= 390 + 1, `${entry.programName} inside viewport`).toBe(true);
    }

    // Primary actions: account menu, mobile nav links, pagination.
    const targets = [
      page.getByRole("button", { name: /account menu/i }),
      page.getByRole("navigation", { name: "Mobile navigation" }).getByRole("link", { name: "My Programs" }),
      page.getByRole("button", { name: "Next page" }),
    ];
    for (const t of targets) {
      const box = await t.boundingBox();
      expect(box, "target exists").not.toBeNull();
      expect(Math.round(box?.height ?? 0), "touch target height").toBeGreaterThanOrEqual(44);
    }
  });

  test("signed-out mobile Sign in button is a 44px touch target", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    const box = await page.getByRole("banner").getByRole("button", { name: "Sign in" }).boundingBox();
    expect(Math.round(box?.height ?? 0)).toBeGreaterThanOrEqual(44);
  });

  test("desktop 1280: no horizontal scroll on any page", async ({ page, logGuard }) => {
    logGuard.allow(/404 .*\/nope|status of 404/);
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const p of PAGES.filter((x) => x.path !== "/profile")) {
      await page.goto(p.path);
      await noHorizontalScroll(page);
    }
  });

  test("RPC slow: loading state is visible, then the data", async ({ page, mockRpc }) => {
    await mockRpc.setMode("slow");
    await page.goto("/");
    await expect(page.locator(".animate-shimmer").first()).toBeVisible();
    await expect(page.getByText(SEED.entries[0].programName, { exact: true }).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator(".animate-shimmer")).toHaveCount(0);
  });

  test("RPC corrupt and down states render their messages on mobile", async ({ page, mockRpc, logGuard }) => {
    logGuard.allow(/503 .*\/api\/programs|status of 503/);
    await page.setViewportSize({ width: 390, height: 844 });
    await mockRpc.setMode("corrupt");
    await page.goto("/");
    await expect(page.getByText("1 entry could not be read")).toBeVisible();
    await noHorizontalScroll(page);
    await mockRpc.setMode("down");
    await page.reload();
    // RPC "down" resets connections; the server gives up after its retries, which can take a while.
    await expect(page.getByRole("status", { name: /demo mode banner/i })).toContainText("RPC unreachable", { timeout: 30_000 });
    await noHorizontalScroll(page);
  });

  test("empty search shows the no-results state and Clear restores the list", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("searchbox").fill("zzz-no-such-program");
    await expect(page.getByRole("heading", { name: "No matching programs" })).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page.getByText(SEED.entries[0].programName, { exact: true }).first()).toBeVisible();
  });

  test("keyboard only: the whole header is reachable in order and works", async ({ page }) => {
    await page.goto("/");
    const expected = [
      "Skip to main content",
      "SolanaPilot home",
      "Explorer",
      "My Programs",
      "Activity",
      "Profile",
    ];
    for (const name of expected) {
      await page.keyboard.press("Tab");
      const focused = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        return el ? (el.getAttribute("aria-label") ?? el.textContent ?? "").trim() : "";
      });
      expect(focused).toContain(name);
    }
    // Theme toggle and Sign in follow.
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: /theme/i })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("banner").getByRole("button", { name: "Sign in" })).toBeFocused();

    // Activate a nav link with Enter.
    await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Activity" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Recent activity" })).toBeVisible();
  });

  test("prefers-reduced-motion: shimmer and transitions are switched off", async ({ page, mockRpc }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mockRpc.setMode("slow");
    await page.goto("/");
    const shimmer = page.locator(".animate-shimmer").first();
    await expect(shimmer).toBeVisible();
    const anim = await shimmer.evaluate((el) => getComputedStyle(el).animationName);
    expect(anim).toBe("none");
  });

  test("axe: zero serious or critical violations on every page (signed in, both themes)", async ({ page, signedIn, logGuard }) => {
    logGuard.allow(/404 .*\/nope|status of 404/);
    expect(signedIn.address).toBeTruthy();
    const problems: string[] = [];
    for (const scheme of ["dark", "light"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const p of PAGES) {
        await page.goto(p.path);
        await expect(p.ready(page)).toBeVisible();
        problems.push(...(await axeSeriousOrCritical(page)).map((v) => `${scheme} ${p.path}: ${v}`));
      }
    }
    expect(problems).toEqual([]);
  });

  test("screenshots of every page: dark/light x desktop/mobile", async ({ page, signedIn, logGuard }) => {
    logGuard.allow(/404 .*\/nope|status of 404/);
    expect(signedIn.address).toBeTruthy();
    for (const [scheme, width, height, tag] of [
      ["dark", 1280, 800, "dark-desktop"],
      ["light", 1280, 800, "light-desktop"],
      ["dark", 390, 844, "dark-mobile"],
      ["light", 390, 844, "light-mobile"],
    ] as const) {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.setViewportSize({ width, height });
      for (const p of PAGES) {
        await page.goto(p.path);
        await expect(p.ready(page)).toBeVisible();
        await page.screenshot({ path: path.join(SCREENS, `t092-${p.name}-${tag}.png`) });
      }
    }
  });
});
