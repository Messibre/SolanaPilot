import { test, expect } from "./fixtures";

// The E2E build sets NEXT_PUBLIC_SITE_URL=https://explorer.e2e.test (see playwright.config.ts).
const SITE = "https://explorer.e2e.test";

test.describe("SEO, icons and crawler files", () => {
  test("robots.txt allows public pages, blocks per-user pages, names the sitemap", async ({ request }) => {
    const res = await request.get("/robots.txt");
    expect(res.status()).toBe(200);
    const body = await res.text();
    expect(body).toMatch(/User-Agent: \*/i);
    expect(body).toContain("Allow: /api/programs");
    for (const path of ["/api/", "/profile", "/programs"]) expect(body).toContain(`Disallow: ${path}`);
    expect(body).toContain(`Sitemap: ${SITE}/sitemap.xml`);
  });

  test("sitemap.xml lists only public pages", async ({ request }) => {
    const res = await request.get("/sitemap.xml");
    expect(res.status()).toBe(200);
    const body = await res.text();
    expect(body).toContain(`<loc>${SITE}/</loc>`);
    expect(body).toContain(`<loc>${SITE}/activity</loc>`);
    expect(body).not.toContain("/profile");
    expect(body).not.toMatch(/<loc>[^<]*\/programs<\/loc>/);
  });

  test("llms.txt describes the site for agents", async ({ request }) => {
    const res = await request.get("/llms.txt");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("text/plain");
    const body = await res.text();
    expect(body).toMatch(/^# SolanaPilot Registry/);
    expect(body).toContain(`${SITE}/api/programs`);
  });

  test("home page has icons, canonical, Open Graph and Twitter tags", async ({ page, request }) => {
    await page.goto("/");
    const head = page.locator("head");
    await expect(head.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveCount(1);
    await expect(head.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
    await expect(head.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`^${SITE}/?$`));
    await expect(head.locator('meta[property="og:image"]')).toHaveAttribute("content", new RegExp(`^${SITE}/opengraph-image\\.png`));
    await expect(head.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
    await expect(head.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");

    for (const asset of ["/favicon.ico", "/icon.svg", "/apple-icon.png", "/opengraph-image.png", "/images/mark.svg"]) {
      const res = await request.get(asset);
      expect(res.status(), asset).toBe(200);
    }
    // The header logo is the small SVG mark, not a 700 KB PNG.
    await expect(page.locator('header img[src*="mark.svg"]').first()).toBeVisible();
  });

  test("per-user page is noindex", async ({ page }) => {
    await page.goto("/programs");
    await expect(page.locator('head meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  });
});
