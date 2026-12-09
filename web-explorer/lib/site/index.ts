/**
 * Public site URL for SEO files and metadata (F-19). Comes from NEXT_PUBLIC_SITE_URL only; when it is
 * unset or invalid nothing claims an absolute URL (sitemap is empty, robots omits the sitemap line).
 */
export function siteUrl(raw: string | undefined = process.env.NEXT_PUBLIC_SITE_URL): URL | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url : undefined;
  } catch {
    return undefined;
  }
}

/** Pages anyone may see and that are worth indexing. */
export const PUBLIC_PATHS = ["/", "/activity"] as const;

/** Per-user or machine-only paths: never indexed, never crawled. */
export const PRIVATE_PATHS = ["/api/", "/profile", "/programs"] as const;

/** Robots meta for per-user pages (belt and braces next to robots.txt). */
export const NOINDEX = { index: false, follow: false } as const;
