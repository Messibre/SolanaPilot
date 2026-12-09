import NextAuth from "next-auth";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { authConfig, routeGuard } from "./auth.config";

/**
 * Next 16 Proxy. Two jobs:
 * 1. The ONE source of security headers, including a per-request nonce CSP (F-10). The allowed
 *    sources are listed in docs/SECURITY.md.
 * 2. Optimistic auth gate for /profile and /api/account: the session JWT is decoded and verified with
 *    the edge-safe Auth.js config, so junk or forged cookies count as signed out (F-07). Pages and
 *    routes still re-check `auth()` server-side.
 */
const { auth } = NextAuth(authConfig);

function buildCsp(nonce: string): string {
  const dev = process.env.NODE_ENV === "development";
  return [
    "default-src 'self'",
    // Scripts: only those carrying this request's nonce (and what they load, via strict-dynamic).
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    // React/Radix set style attributes at runtime; nonces cannot cover attributes.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

function applySecurityHeaders(res: Response, csp: string): Response {
  res.headers.set("Content-Security-Policy", csp);
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  return res;
}

const guard = auth((request) => {
  const decision = routeGuard(request.nextUrl.pathname, Boolean(request.auth?.user?.id));
  if (decision === "unauthorized") {
    return NextResponse.json({ error: "Unauthorized. Please sign in to access this resource." }, { status: 401 });
  }
  if (decision === "redirect") {
    const url = new URL("/", request.nextUrl.origin);
    url.searchParams.set("auth_required", "true");
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}) as unknown as (request: NextRequest, event: NextFetchEvent) => Promise<Response | undefined>;

function isProtected(pathname: string): boolean {
  return pathname === "/profile" || pathname.startsWith("/profile/") || pathname.startsWith("/api/account");
}

export async function proxy(request: NextRequest, event: NextFetchEvent): Promise<Response> {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = buildCsp(nonce);

  let carryCookies: string[] = [];
  if (isProtected(request.nextUrl.pathname)) {
    const gated = await guard(request, event);
    if (gated && (gated.status !== 200 || gated.headers.has("location"))) {
      return applySecurityHeaders(gated, csp);
    }
    carryCookies = gated?.headers.getSetCookie() ?? [];
  }

  // Pass the nonce to the renderer (layout reads x-nonce; Next adds it to its own scripts).
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  for (const cookie of carryCookies) response.headers.append("set-cookie", cookie);
  return applySecurityHeaders(response, csp);
}

export const config = {
  matcher: [
    {
      source: "/((?!_next/static|_next/image|favicon.ico|images/|fonts/).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
