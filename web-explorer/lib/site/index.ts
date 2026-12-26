import type { Metadata } from "next";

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

/** Pages anyone may see and that are worth indexing. The program pages come from the registry. */
export const PUBLIC_PATHS = ["/", "/explorer", "/activity"] as const;

/** Per-user or machine-only paths: never indexed, never crawled. "/programs" does not cover "/program/<id>". */
export const PRIVATE_PATHS = ["/api/", "/profile", "/programs"] as const;

/** Robots meta for per-user pages (belt and braces next to robots.txt). */
export const NOINDEX = { index: false, follow: false } as const;

export const REPOSITORY_URL = "https://github.com/Messibre/SolanaPilot";
/** The section of README.md that tells how to install and start. */
export const START_URL = `${REPOSITORY_URL}#start`;

interface PageText {
  title: string;
  description: string;
  /** Where the page is, without what does not change it: "/explorer". */
  path: string;
}

/**
 * The head of a public page: title, description, canonical address and share preview. Without a site URL
 * it claims no address. A page with its own opengraph-image file passes `hasOwnImage`.
 */
export function pageMetadata({ title, description, path }: PageText, options: { hasOwnImage?: boolean } = {}): Metadata {
  const site = siteUrl();
  const images = options.hasOwnImage ? {} : { images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "From an idea to a Solana program" }] };
  const openGraph = { type: "website", siteName: "SolanaPilot", locale: "en_US", title, description } as const;
  if (!site) return { title, description, openGraph, twitter: { card: "summary", title, description } };
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { ...openGraph, url: path, ...images },
    twitter: { card: "summary_large_image", title, description, ...images },
  };
}
