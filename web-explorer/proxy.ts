import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig, routeGuard } from "./auth.config";

/**
 * Next 16 Proxy (replaces middleware.ts). The session JWT is decoded and verified with the
 * edge-safe Auth.js config, so a junk or forged cookie counts as signed out (F-07).
 * Pages still re-check `auth()` server-side; this is the optimistic first gate.
 */
const { auth } = NextAuth(authConfig);

export const proxy = auth((request) => {
  const isSignedIn = Boolean(request.auth?.user?.id);
  const decision = routeGuard(request.nextUrl.pathname, isSignedIn);

  if (decision === "unauthorized") {
    return NextResponse.json(
      { error: "Unauthorized. Please sign in to access this resource." },
      { status: 401 },
    );
  }
  if (decision === "redirect") {
    const redirectUrl = new URL("/", request.nextUrl.origin);
    redirectUrl.searchParams.set("auth_required", "true");
    return NextResponse.redirect(redirectUrl);
  }

  const response = NextResponse.next();
  // Security headers (consolidated into one source in T-090).
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  response.headers.set("Content-Security-Policy", "frame-ancestors 'none';");
  return response;
});

export const config = {
  matcher: ["/profile", "/profile/:path*", "/api/account/:path*"],
};
