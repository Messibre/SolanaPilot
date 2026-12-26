import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Security headers (incl. a per-request nonce CSP) have ONE source: proxy.ts (F-10).
 * Type errors fail the build (no ignoreBuildErrors).
 */
/** @type {import('next').NextConfig} */
const nextConfig = {
  outputFileTracingRoot: __dirname,
  poweredByHeader: false,
  // Titles, canonical links and share previews are always in the <head>, not only for the bots Next.js knows.
  htmlLimitedBots: /.*/,
};

export default nextConfig;
