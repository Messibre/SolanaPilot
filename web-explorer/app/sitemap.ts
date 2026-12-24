import type { MetadataRoute } from "next";
import { programHref } from "@/lib/registry/explorer-url";
import { loadRegistry } from "@/lib/registry/load";
import { PUBLIC_PATHS, siteUrl } from "@/lib/site";

// Made for each request from the shared registry reading, never while the site is built.
export const dynamic = "force-dynamic";

/** A sitemap may have 50,000 addresses. */
const MAX_PROGRAMS = 45_000;

/** The public pages, and one page for each program. Without the network it lists the public pages. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  if (!base) return [];
  const registry = await loadRegistry();
  const programs = registry.ok ? registry.entries.slice(0, MAX_PROGRAMS) : [];
  return [
    ...PUBLIC_PATHS.map((path) => ({ url: new URL(path, base).toString() })),
    ...programs.map((p) => ({ url: new URL(programHref(p.programId), base).toString(), lastModified: p.lastDeployed })),
  ];
}
