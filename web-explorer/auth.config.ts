import type { NextAuthConfig } from "next-auth";

/**
 * Edge-safe Auth.js configuration (no Prisma, no providers that touch the database).
 * Shared by `auth.ts` (full config) and `proxy.ts`, which uses it to VALIDATE the session JWT
 * instead of only checking that a cookie exists (F-07).
 */
export const authConfig = {
  providers: [],
  session: { strategy: "jwt", maxAge: 7 * 24 * 60 * 60 },
  secret: process.env.AUTH_SECRET,
  trustHost: true,
  // Explicit: without it the proxy resolved the session endpoint to "/session" and every JWT read as signed out.
  basePath: "/api/auth",
  pages: {
    // Users never land on the raw Auth.js pages; the home page shows the sign-in dialog.
    signIn: "/",
    error: "/?auth_error=true",
  },
  callbacks: {
    session({ session, token }) {
      const userId = typeof token.sub === "string" ? token.sub : "";
      const providers = Array.isArray(token.providers) ? (token.providers as string[]) : [];
      const name = typeof token.name === "string" ? token.name : null;
      return {
        ...session,
        userId,
        providers,
        user: { ...session.user, id: userId, name, providers },
      };
    },
  },
} satisfies NextAuthConfig;

/** Routes that require a valid session. */
export function routeGuard(pathname: string, isSignedIn: boolean): "allow" | "redirect" | "unauthorized" {
  if (isSignedIn) return "allow";
  if (pathname === "/profile" || pathname.startsWith("/profile/")) return "redirect";
  if (pathname.startsWith("/api/account")) return "unauthorized";
  return "allow";
}
