import "server-only";
import { NextResponse } from "next/server";
import { enforceRateLimit, type RateLimiter } from "@/lib/http";
import type { NonceStore } from "./nonce-store";

const NONCE_TTL_MS = 5 * 60 * 1000;

/**
 * GET /api/auth/nonce. Rate limited (shared lib/http limiter). If the nonce store (database) fails,
 * answer 503 auth_unavailable and log it — never hand out a nonce that cannot be verified (F-09).
 */
export function createNonceHandler(deps: { store: NonceStore; limiter: RateLimiter }) {
  return async function GET(request: Request): Promise<Response> {
    const limited = await enforceRateLimit(request, deps.limiter);
    if (limited) return limited;

    try {
      const { nonce, expiresAt } = await deps.store.createNonce(NONCE_TTL_MS);
      return NextResponse.json(
        { nonce, expiresAt: expiresAt.toISOString() },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    } catch {
      console.warn("[auth] nonce store unavailable: answering 503 auth_unavailable");
      return NextResponse.json(
        { error: { code: "auth_unavailable", message: "Sign-in is temporarily unavailable." } },
        { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "30" } },
      );
    }
  };
}
