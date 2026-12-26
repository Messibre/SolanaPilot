import type { Page } from "@playwright/test";
import { expect, SEED } from "./fixtures";

const heading = (name: string | RegExp) => (page: Page) => page.getByRole("heading", { name, level: 1 });
export const byName = (name: string) => {
  const entry = SEED.entries.find((e) => e.programName === name);
  if (!entry) throw new Error(`no seed entry ${name}`);
  return entry;
};

/** Every kind of page, with the heading that says it is there. */
export const PAGES = [
  { path: "/", name: "home", ready: heading(/^Describe a Solana program/) },
  { path: "/explorer", name: "explorer", ready: heading("Registry explorer") },
  { path: "/explorer?search=nothing-like-this", name: "explorer-no-result", ready: heading("Registry explorer") },
  { path: `/program/${byName("Token Vault").programId}`, name: "program", ready: heading("Token Vault") },
  { path: `/program/${byName("Escrow Swap").programId}`, name: "program-wrong-owner", ready: heading("Escrow Swap") },
  { path: "/program/nope", name: "program-not-found", ready: heading("Program not found") },
  { path: "/programs", name: "my-programs", ready: heading("My Programs") },
  { path: "/activity", name: "activity", ready: heading("Recent activity") },
  { path: "/profile", name: "profile", ready: heading("Profile") },
  { path: "/nope", name: "404", ready: heading("Page not found") },
] as const;

/** The two pages above that must answer with 404. */
export const EXPECTED_404 = /404 .*\/nope|status of 404/;

export const WIDTHS = [360, 768, 1440] as const;
export const THEMES = ["light", "dark"] as const;

export async function expectNoSidewaysScroll(page: Page, what: string): Promise<void> {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth, `${what} must not scroll sideways`).toBeLessThanOrEqual(clientWidth);
}
