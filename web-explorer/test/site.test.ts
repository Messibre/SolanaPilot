import { describe, expect, it, vi, afterEach } from "vitest";
import { siteUrl } from "@/lib/site";

afterEach(() => vi.unstubAllEnvs());

describe("siteUrl", () => {
  it("is undefined when unset, invalid or not http(s)", () => {
    expect(siteUrl(undefined)).toBeUndefined();
    expect(siteUrl("")).toBeUndefined();
    expect(siteUrl("not a url")).toBeUndefined();
    expect(siteUrl("javascript:alert(1)")).toBeUndefined();
  });
  it("parses a valid URL", () => {
    expect(siteUrl("https://registry.example.com")?.origin).toBe("https://registry.example.com");
  });
});

describe("robots and sitemap", () => {
  it("omit absolute URLs without a site URL", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    const robots = (await import("@/app/robots")).default();
    expect(robots.sitemap).toBeUndefined();
    expect((await import("@/app/sitemap")).default()).toEqual([]);
  });
  it("block per-user pages and list only public pages", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://registry.example.com");
    const robots = (await import("@/app/robots")).default();
    const rule = Array.isArray(robots.rules) ? robots.rules[0] : robots.rules;
    expect(rule.disallow).toEqual(["/api/", "/profile", "/programs"]);
    expect(robots.sitemap).toBe("https://registry.example.com/sitemap.xml");
    const urls = (await import("@/app/sitemap")).default().map((e) => e.url);
    expect(urls).toEqual(["https://registry.example.com/", "https://registry.example.com/activity"]);
  });
});
