import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { accountRateLimiter, enforceRateLimit, isSameOrigin, serverCookie } from "@/lib/http";
import { createLinkIntent, LINK_INTENT_COOKIE, LINK_INTENT_TTL_SECONDS } from "@/lib/accounts/link-intent";

/**
 * POST /api/account/link/github — called from Profile right before signIn("github").
 * Sets a signed, short-lived httpOnly link intent for the CURRENT user (F-13).
 */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const limited = await enforceRateLimit(request, accountRateLimiter);
  if (limited) return limited;

  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(LINK_INTENT_COOKIE, createLinkIntent(userId, process.env.AUTH_SECRET ?? ""), serverCookie(LINK_INTENT_TTL_SECONDS));
  return res;
}
