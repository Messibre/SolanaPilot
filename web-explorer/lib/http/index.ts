import { NextResponse } from "next/server";
import { siwsExpectations, trustsProxy } from "@/lib/env";

export interface RateLimiterOptions {
  windowMs: number;
  max: number;
}

export interface RateLimiter {
  check(key: string): Promise<{ isAllowed: boolean; retryAfterSeconds?: number }>;
}

/**
 * THE rate limiter implementation.
 *
 * In-memory sliding window, PER SERVER INSTANCE: on serverless platforms each instance counts on its
 * own, so the effective limit is (instances x max). Swap point: implement `RateLimiter` with a shared
 * store (e.g. Redis) and pass it where the limiters below are used.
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

let warnedAboutProxy = false;

/**
 * Client identity for rate limiting. Forwarded headers are only read behind a trusted proxy
 * (TRUST_PROXY=1, or on Vercel). The LAST x-forwarded-for entry counts: that one is written by the
 * trusted proxy, the ones before it can be made up by the client. Otherwise all callers share one key.
 */
export function clientIp(request: Request, env: Record<string, string | undefined> = process.env): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  if (trustsProxy(env)) return ipKey(forwarded || request.headers.get("x-real-ip")?.trim() || "direct");
  if (forwarded && env.NODE_ENV === "production" && !warnedAboutProxy) {
    warnedAboutProxy = true;
    console.warn("[setup] WARNING: requests come through a proxy but TRUST_PROXY is not 1. All visitors share one rate limit.");
  }
  return "direct";
}

/** One IPv6 customer usually owns a whole /64, so it counts as one client. */
function ipKey(ip: string): string {
  if (!ip.includes(":") || /^::ffff:/i.test(ip)) return ip;
  const [head, tail] = ip.split("::");
  const groups = head.split(":");
  const missing = tail === undefined ? 0 : 8 - groups.length - tail.split(":").length;
  return [...groups, ...Array<string>(Math.max(0, missing)).fill("0")].slice(0, 4).join(":");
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
/** Room for a class or hackathon behind one address. Each attempt also needs a nonce, which is limited too. */
export const signInRateLimiter = new InMemoryRateLimiter({ windowMs: 60_000, max: 20 });
export const accountRateLimiter = new InMemoryRateLimiter({ windowMs: 60_000, max: 20 });

/** Account changes are only accepted from our own pages. Browsers always send Origin on a POST. */
export function isSameOrigin(request: Request): boolean {
  return request.headers.get("origin") === siwsExpectations().uri;
}

/** A cookie that scripts cannot read and that is only sent over https when the site uses https. */
export function serverCookie(maxAgeSeconds: number) {
  const secure = siwsExpectations().uri.startsWith("https:");
  return { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: maxAgeSeconds } as const;
}

const MAX_BODY_BYTES = 10 * 1024;

/** The JSON body, or null when it is not JSON or larger than any request this site makes. */
export async function readJson(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    return null;
  }
}
