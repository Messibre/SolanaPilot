import { test, expect, SEED } from "./fixtures";
import { GOOGLE_TAG, startOfflineApp } from "./support/offline-app";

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

  test("sitemap.xml lists only public pages, with every registered program", async ({ request }) => {
    const res = await request.get("/sitemap.xml");
    expect(res.status()).toBe(200);
    const body = await res.text();
    for (const path of ["/", "/explorer", "/activity", ...SEED.entries.map((e) => `/program/${e.programId}`)]) {
      expect(body).toContain(`<loc>${SITE}${path}</loc>`);
    }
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
    await expect(head.locator('meta[property="og:image"]')).toHaveAttribute("content", new RegExp(`^${SITE}/opengraph-image`));
    await expect(head.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
    await expect(head.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");

    for (const asset of ["/favicon.ico", "/icon.svg", "/apple-icon.png", "/opengraph-image"]) {
      const res = await request.get(asset);
      expect(res.status(), asset).toBe(200);
    }
    // The header logo is a small drawing in the page, not a 700 KB PNG.
    await expect(page.getByRole("banner").getByRole("link", { name: "SolanaPilot home" }).locator("svg")).toBeVisible();
  });

  test("the home page works without JavaScript for search engines, and its structured data is about the site", async ({ request }) => {
    const html = await (await request.get("/")).text();
    expect(html).toMatch(/<h1[^>]*>Describe a Solana program/);
    const data = /<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/.exec(html)?.[1] ?? "";
    expect(JSON.stringify(JSON.parse(data))).toContain(SITE);
    expect(html).not.toContain("google-site-verification"); // not set here
  });

  test("the tag of Google Search Console comes from the environment", async ({ request }) => {
    const app = await startOfflineApp();
    try {
      expect(await (await request.get(app.url)).text()).toContain(`<meta name="google-site-verification" content="${GOOGLE_TAG}"/>`);
    } finally {
      app.stop();
    }
  });

  test("per-user page is noindex", async ({ page }) => {
    await page.goto("/programs");
    await expect(page.locator('head meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  });
});
