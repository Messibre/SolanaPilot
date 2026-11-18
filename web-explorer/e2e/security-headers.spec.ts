import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { test, expect } from "./fixtures";
import { WEB_ROOT } from "./support/env";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

test.describe("CSP and build gates (T-090, F-10/F-11)", () => {
  for (const route of ["/", "/programs", "/activity", "/nope"]) {
    test(`CSP present, scripts run, zero violations on ${route}`, async ({ page, logGuard }) => {
      if (route === "/nope") logGuard.allow(/404 .*\/nope|status of 404/);
      const violations: string[] = [];
      await page.exposeFunction("__cspViolation", (v: string) => violations.push(v));
      await page.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (e) =>
          (window as unknown as { __cspViolation(v: string): void }).__cspViolation(`${e.violatedDirective} ${e.blockedURI}`),
        );
      });

      const response = await page.goto(route);
      const csp = response?.headers()["content-security-policy"] ?? "";
      expect(csp).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
      expect(csp).toContain("frame-ancestors 'none'");

      // Next's inline flight-data scripts only execute if they carry this request's nonce.
      await page.waitForFunction(() => Array.isArray((self as unknown as { __next_f?: unknown }).__next_f));
      if (route !== "/nope") {
        // Hydrated client code runs: the sign-in dialog opens.
        await page.getByRole("banner").getByRole("button", { name: "Sign in", exact: true }).click();
        await expect(page.getByRole("dialog", { name: "Sign in" })).toBeVisible();
      }
      expect(violations).toEqual([]);
    });
  }

  test("CSP on /profile when signed in, and no violations", async ({ page, signedIn }) => {
    expect(signedIn.address).toBeTruthy();
    const violations: string[] = [];
    page.on("console", (m) => {
      if (/Content Security Policy|Refused to/i.test(m.text())) violations.push(m.text());
    });
    const response = await page.goto("/profile");
    expect(response?.headers()["content-security-policy"]).toMatch(/'nonce-/);
    await expect(page.getByRole("list", { name: "Linked sign-in methods" })).toBeVisible();
    expect(violations).toEqual([]);
  });

  test("build is offline-safe: no Google Fonts anywhere in the build output", async () => {
    const files = walk(path.join(WEB_ROOT, ".next")).filter((f) => /\.(js|css|html|json|rsc)$/.test(f));
    expect(files.length).toBeGreaterThan(0);
    const hits = files.filter((f) => /fonts\.(googleapis|gstatic)\.com/.test(readFileSync(f, "utf8")));
    expect(hits.map((f) => path.relative(WEB_ROOT, f))).toEqual([]);
    expect(readFileSync(path.join(WEB_ROOT, "app", "layout.tsx"), "utf8")).not.toContain("next/font/google");
  });
});
