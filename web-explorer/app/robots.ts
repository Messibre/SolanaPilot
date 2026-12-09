import type { MetadataRoute } from "next";
import { PRIVATE_PATHS, siteUrl } from "@/lib/site";

// Search engines and AI agents/crawlers may read the public registry; per-user pages and the API are
// off limits. To opt out of AI training crawlers, add rules for e.g. GPTBot, Google-Extended, CCBot.
export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();
  return {
    rules: [{ userAgent: "*", allow: ["/", "/api/programs"], disallow: [...PRIVATE_PATHS] }],
    ...(base ? { sitemap: new URL("/sitemap.xml", base).toString(), host: base.origin } : {}),
  };
}
