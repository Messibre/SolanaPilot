import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect, SEED } from "./fixtures";
import { EXPECTED_404, expectNoSidewaysScroll, PAGES, THEMES, WIDTHS } from "./pages";

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

async function axeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} node(s) e.g. ${v.nodes[0]?.html.slice(0, 160)} | ${(v.nodes[0]?.failureSummary ?? "").replace(/\s+/g, " ").slice(0, 200)}`);
}

/** Links and buttons that are smaller than a finger. Links inside a sentence are exempt (WCAG 2.5.8). */
async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("a[href], button, input, select")]
      .filter((el) => el.checkVisibility() && !el.classList.contains("skip-link") && !el.closest("p") && !el.closest("h1, h2, h3"))
      .filter((el) => {
        const own = el.getBoundingClientRect().height;
        const over = getComputedStyle(el, "::after").position === "absolute" ? (el.closest("tr, li")?.getBoundingClientRect().height ?? 0) : 0;
        return Math.round(Math.max(own, over)) < 44;
      })
      .map((el) => el.outerHTML.slice(0, 120)),
  );
}

test.describe("responsive, states and accessibility (T-092)", () => {
  // Many page loads in single scenarios.
  test.describe.configure({ timeout: 240_000 });

  test("mobile 390x844: every page fits, list is readable, primary actions are >= 44px", async ({ page, signedIn, logGuard }) => {
    logGuard.allow(EXPECTED_404);
    expect(signedIn.address).toBeTruthy();
    await page.setViewportSize({ width: 390, height: 844 });
    for (const p of PAGES) {
      await page.goto(p.path);
      await expect(p.ready(page)).toBeVisible();
      await expectNoSidewaysScroll(page, page.url());
      expect(await smallTargets(page), p.path).toEqual([]);
    }

    // Registry list on mobile: every seeded program name is visible within the viewport width.
    await page.goto("/explorer");
    for (const entry of SEED.entries) {
      const name = page.getByText(entry.programName, { exact: true }).first();
      await expect(name).toBeVisible();
      const box = await name.boundingBox();
      expect(box && box.x >= 0 && box.x + box.width <= 390 + 1, `${entry.programName} inside viewport`).toBe(true);
    }

    // Primary actions: account menu, mobile nav links, search.
    const targets = [
      page.getByRole("button", { name: /account menu/i }),
      page.getByRole("navigation", { name: "Mobile navigation" }).getByRole("link", { name: "My Programs" }),
      page.getByRole("button", { name: "Search", exact: true }),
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

  test("no sideways scrolling: every page at 320 px, and with text twice as large", async ({ page, signedIn, logGuard }) => {
    logGuard.allow(EXPECTED_404);
    expect(signedIn.address).toBeTruthy();
    for (const p of PAGES) {
      await page.setViewportSize({ width: 320, height: 640 });
      await page.goto(p.path);
      await expect(p.ready(page)).toBeVisible();
      await expectNoSidewaysScroll(page, `${p.path} at 320 px`);
      for (const width of [640, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
        await expectNoSidewaysScroll(page, `${p.path} at ${width} px with 200 % text`);
      }
    }
  });

  test("RPC slow: loading state is visible, then the data", async ({ page, mockRpc }) => {
    await mockRpc.setMode("slow");
    await page.goto("/explorer", { waitUntil: "commit" });
    await expect(page.locator(".placeholder").first()).toBeVisible();
    await expect(page.getByText("Reading the registry from the network")).toBeVisible();
    await expect(page.getByText(SEED.entries[0].programName, { exact: true }).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator(".placeholder")).toHaveCount(0);
  });

  test("RPC corrupt and down states render their messages on mobile", async ({ page, mockRpc }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockRpc.setMode("corrupt");
    await page.goto("/explorer");
    await expect(page.getByText("1 entry could not be read")).toBeVisible();
    await expectNoSidewaysScroll(page, page.url());
    await mockRpc.setMode("down");
    await page.reload();
    // RPC "down" resets connections; the server gives up after its retries, which can take a while.
    await expect(page.getByRole("status").filter({ hasText: "does not answer right now" })).toBeVisible({ timeout: 30_000 });
    await expectNoSidewaysScroll(page, page.url());
  });

  test("empty search shows the no-results state and a way back to the list", async ({ page }) => {
    await page.goto("/explorer");
    await page.getByRole("searchbox").fill("zzz-no-such-program");
    await page.getByRole("searchbox").press("Enter");
    await expect(page.getByRole("heading", { name: "No matching programs" })).toBeVisible();
    await page.getByRole("link", { name: "Show all programs" }).click();
    await expect(page.getByText(SEED.entries[0].programName, { exact: true }).first()).toBeVisible();
  });

  test("keyboard only: the whole header is reachable in order and works", async ({ page }) => {
    await page.goto("/");
    const expected = [
      "Skip to main content",
      "SolanaPilot home",
      "Explorer",
      "Activity",
      "My Programs",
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

  test("prefers-reduced-motion: placeholder and transitions are switched off", async ({ page, mockRpc }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mockRpc.setMode("slow");
    await page.goto("/explorer", { waitUntil: "commit" });
    const placeholder = page.locator(".placeholder").first();
    await expect(placeholder).toBeVisible();
    await expect(placeholder).toHaveCSS("animation-name", "none");
  });

  test("keyboard only: what has the focus is never hidden behind a bar", async ({ page }) => {
    for (const [width, height] of [[360, 640], [1280, 700]] as const) {
      await page.setViewportSize({ width, height });
      for (const path of ["/", "/explorer"]) {
        await page.goto(path);
        const hidden: string[] = [];
        for (const key of ["Tab", "Shift+Tab"]) {
          for (let i = 0; i < 45; i++) {
            await page.keyboard.press(key);
            const covered = await page.evaluate(() => {
              const el = document.activeElement;
              if (!(el instanceof HTMLElement) || el === document.body) return null;
              const box = el.getBoundingClientRect();
              const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
              return top && (el.contains(top) || top.contains(el)) ? null : el.outerHTML.slice(0, 100);
            });
            if (covered) hidden.push(covered);
          }
        }
        expect(hidden, `${path} at ${width}`).toEqual([]);
      }
    }
  });

  for (const scheme of THEMES) {
    test(`axe and no sideways scrolling: every page at ${WIDTHS.join(", ")} px, ${scheme} (signed in)`, async ({ page, signedIn, logGuard }) => {
      logGuard.allow(EXPECTED_404);
      expect(signedIn.address).toBeTruthy();
      await page.emulateMedia({ colorScheme: scheme });
      const problems: string[] = [];
      for (const p of PAGES) {
        await page.goto(p.path);
        await expect(p.ready(page)).toBeVisible();
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 900 });
          await expectNoSidewaysScroll(page, `${p.path} at ${width}`);
          problems.push(...(await axeViolations(page)).map((v) => `${p.path} ${width}: ${v}`));
        }
      }
      expect(problems).toEqual([]);
    });
  }

  test("axe: the open sign-in dialog", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("banner").getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("dialog", { name: "Sign in" })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
  });
});
