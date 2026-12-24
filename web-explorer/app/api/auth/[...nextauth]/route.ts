import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { handlers } from "@/auth";
import { siwsExpectations } from "@/lib/env";
import { enforceRateLimit, signInRateLimiter } from "@/lib/http";

export const GET = handlers.GET;

/** Sign-in attempts are limited: each one costs a signature check and a database lookup. */
export async function POST(request: NextRequest): Promise<Response> {
  if (request.nextUrl.pathname.endsWith("/callback/solana")) {
    const limited = await enforceRateLimit(request, signInRateLimiter);
    if (limited) {
      // The Auth.js client reads the error from this URL.
      return NextResponse.json({ url: `${siwsExpectations().uri}/?error=RateLimited` }, { status: 429, headers: limited.headers });
    }
  }
  return handlers.POST(request);
}
