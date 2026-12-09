import { NextResponse } from "next/server";
import { z } from "zod";

export interface RateLimiterOptions {
  windowMs: number;
  max: number;
}

export interface RateLimiter {
  check(key: string): Promise<{ isAllowed: boolean; retryAfterSeconds?: number }>;
}

/**
 * THE rate limiter implementation (F-09: there used to be a second copy in the nonce route).
 *
 * In-memory sliding window, PER SERVER INSTANCE: on serverless platforms each instance counts on its
 * own, so the effective limit is (instances x max). Swap point: implement `RateLimiter` with a shared
 * store (e.g. Redis/Upstash) and pass it where `nonceRateLimiter` / `accountRateLimiter` are used.
 *
 * Memory is bounded: at most `maxKeys` clients are tracked; the least recently seen key is evicted.
 */
export class InMemoryRateLimiter implements RateLimiter {
  private requests = new Map<string, number[]>();
  private readonly windowMs: number;
  private readonly max: number;
  private readonly maxKeys: number;
  private readonly now: () => number;

  constructor(options: RateLimiterOptions & { maxKeys?: number; now?: () => number }) {
    this.windowMs = options.windowMs;
    this.max = options.max;
    this.maxKeys = options.maxKeys ?? 10_000;
    this.now = options.now ?? (() => Date.now());
  }

  /** Number of tracked keys (for tests and diagnostics). */
  get size(): number {
    return this.requests.size;
  }

  async check(key: string): Promise<{ isAllowed: boolean; retryAfterSeconds?: number }> {
    const now = this.now();
    const valid = (this.requests.get(key) ?? []).filter((t) => now - t < this.windowMs);
    // Re-insert so Map order = least recently seen first.
    this.requests.delete(key);

    if (valid.length >= this.max) {
      this.requests.set(key, valid);
      const retryAfterSeconds = Math.max(1, Math.ceil((valid[0] + this.windowMs - now) / 1000));
      return { isAllowed: false, retryAfterSeconds };
    }

    valid.push(now);
    this.requests.set(key, valid);
    while (this.requests.size > this.maxKeys) {
      const oldest = this.requests.keys().next().value;
      if (oldest === undefined) break;
      this.requests.delete(oldest);
    }
    return { isAllowed: true };
  }
}

/**
 * Client identity for rate limiting. `x-forwarded-for` is spoofable unless a trusted proxy sets it,
 * so it is only read when TRUST_PROXY=1 (e.g. behind Vercel). Otherwise all callers share one key:
 * strict, but never trusts a header the client controls.
 */
export function clientIp(request: Request, env: Record<string, string | undefined> = process.env): string {
  if (env.TRUST_PROXY === "1") {
    const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (forwarded) return forwarded;
    const real = request.headers.get("x-real-ip")?.trim();
    if (real) return real;
  }
  return "direct";
}

/** Returns a 429 response when the caller is over the limit, otherwise null. */
export async function enforceRateLimit(request: Request, limiter: RateLimiter): Promise<Response | null> {
  const { isAllowed, retryAfterSeconds } = await limiter.check(clientIp(request));
  if (isAllowed) return null;
  return NextResponse.json(
    { error: { code: "rate_limited", message: "Too many requests. Please wait a minute and try again." } },
    { status: 429, headers: { "Retry-After": String(retryAfterSeconds ?? 60) } },
  );
}

/** Shared limiters (module singletons, per instance). */
export const nonceRateLimiter = new InMemoryRateLimiter({ windowMs: 60_000, max: 30 });
export const accountRateLimiter = new InMemoryRateLimiter({ windowMs: 60_000, max: 20 });

export interface AuthSessionContext {
  userId: string;
}

export interface ApiHandlerOptions<TInput, TOutput> {
  schema?: z.ZodType<TInput>;
  requireAuth?: boolean;
  getAuthSession?: () => Promise<AuthSessionContext | null>;
  rateLimiter?: RateLimiter;
  maxBodySizeBytes?: number;
  execute: (params: {
    input: TInput;
    session: AuthSessionContext | null;
    request: Request;
  }) => Promise<{ status: number; data?: TOutput; headers?: Record<string, string> }>;
}

const DEFAULT_MAX_BODY_SIZE = 100 * 1024; // 100 KB

/**
 * Creates a standardized API handler with validation, size bounds, auth checks, and rate limiting.
 */
export function createApiHandler<TInput = unknown, TOutput = unknown>(
  options: ApiHandlerOptions<TInput, TOutput>
) {
  const maxBytes = options.maxBodySizeBytes ?? DEFAULT_MAX_BODY_SIZE;

  return async function handleRequest(request: Request): Promise<Response> {
    // 1. Rate Limiting Check
    if (options.rateLimiter) {
      const limited = await enforceRateLimit(request, options.rateLimiter);
      if (limited) return limited;
    }

    // 2. Authentication Check
    let session: AuthSessionContext | null = null;
    if (options.requireAuth || options.getAuthSession) {
      if (options.getAuthSession) {
        session = await options.getAuthSession();
      }

      if (options.requireAuth && !session?.userId) {
        return NextResponse.json(
          { error: "Unauthorized. Authentication required." },
          { status: 401 }
        );
      }
    }

    // 3. Payload size check & Body parsing
    let parsedInput = {} as TInput;

    const contentLength = request.headers.get("content-length");
    if (contentLength && parseInt(contentLength, 10) > maxBytes) {
      return NextResponse.json(
        { error: `Payload too large. Exceeds maximum allowed size of ${maxBytes} bytes.` },
        { status: 413 }
      );
    }

    const method = request.method.toUpperCase();
    if (method === "POST" || method === "PUT" || method === "PATCH") {
      let rawText = "";
      try {
        rawText = await request.text();
      } catch {
        return NextResponse.json({ error: "Failed to read request body." }, { status: 400 });
      }

      // Check byte size of actual read text
      const byteSize = new TextEncoder().encode(rawText).length;
      if (byteSize > maxBytes) {
        return NextResponse.json(
          { error: `Payload too large. Exceeds maximum allowed size of ${maxBytes} bytes.` },
          { status: 413 }
        );
      }

      if (rawText.trim().length > 0) {
        let jsonBody: unknown;
        try {
          jsonBody = JSON.parse(rawText);
        } catch {
          return NextResponse.json(
            { error: "Invalid JSON body syntax." },
            { status: 400 }
          );
        }

        if (options.schema) {
          const validationResult = options.schema.safeParse(jsonBody);
          if (!validationResult.success) {
            return NextResponse.json(
              {
                error: "Validation failed.",
                details: validationResult.error.issues,
              },
              { status: 400 }
            );
          }
          parsedInput = validationResult.data;
        } else {
          parsedInput = jsonBody as TInput;
        }
      } else if (options.schema) {
        // Schema was provided but empty body received
        const validationResult = options.schema.safeParse({});
        if (!validationResult.success) {
          return NextResponse.json(
            {
              error: "Validation failed.",
              details: validationResult.error.issues,
            },
            { status: 400 }
          );
        }
        parsedInput = validationResult.data;
      }
    }

    // 4. Handler execution
    try {
      const response = await options.execute({
        input: parsedInput,
        session,
        request,
      });

      return NextResponse.json(response.data ?? null, {
        status: response.status,
        headers: response.headers,
      });
    } catch {
      return NextResponse.json(
        { error: "Internal server error." },
        { status: 500 }
      );
    }
  };
}

