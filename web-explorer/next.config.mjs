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
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
