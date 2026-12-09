import { describe, it, expect, beforeEach } from "vitest";
import { z } from "zod";
import {
  createApiHandler,
  InMemoryRateLimiter,
  clientIp,
  type RateLimiter,
} from "./index";

describe("HTTP Security Layer & apiHandler (T-067)", () => {
  const testSchema = z.object({
    name: z.string().min(2),
    count: z.number().int().positive(),
  });

  let rateLimiter: RateLimiter;

  beforeEach(() => {
    rateLimiter = new InMemoryRateLimiter({
      windowMs: 60 * 1000,
      max: 3,
    });
  });

  function createMockRequest(options: {
    method?: string;
    body?: string;
    headers?: Record<string, string>;
  }) {
    const headers = new Headers(options.headers ?? {});
    if (options.body && !headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }

    return new Request("http://localhost:3000/api/test", {
      method: options.method ?? "POST",
      headers,
      body: options.body,
    });
  }

  it("1. unauthenticated → 401: rejects request when authentication is required but missing", async () => {
    const handler = createApiHandler({
      schema: testSchema,
      requireAuth: true,
      getAuthSession: async () => null,
      execute: async () => ({ status: 200, data: { success: true } }),
    });

    const req = createMockRequest({
      body: JSON.stringify({ name: "valid", count: 1 }),
    });

    const res = await handler(req);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toMatch(/unauthorized|authentication required/i);
  });

  it("2. malformed body → 400 (never 200): rejects invalid JSON or schema mismatches", async () => {
    const handler = createApiHandler({
      schema: testSchema,
      execute: async () => ({ status: 200, data: { success: true } }),
    });

    // 2a. Invalid JSON syntax
    const malformedJsonReq = createMockRequest({
      body: "{ not valid json: 123",
    });
    const malformedRes = await handler(malformedJsonReq);
    expect(malformedRes.status).toBe(400);
    const malformedBody = await malformedRes.json();
    expect(malformedBody.error).toMatch(/invalid.*json/i);

    // 2b. Schema validation failure (bad types / missing fields)
    const badSchemaReq = createMockRequest({
      body: JSON.stringify({ name: "a", count: -5 }),
    });
    const schemaRes = await handler(badSchemaReq);
    expect(schemaRes.status).toBe(400);
    const schemaBody = await schemaRes.json();
    expect(schemaBody.error).toMatch(/validation failed/i);
  });

  it("3. oversized body → 413: rejects request exceeding max body size", async () => {
    const handler = createApiHandler({
      schema: z.object({ payload: z.string() }),
      maxBodySizeBytes: 1024, // 1 KB max
      execute: async () => ({ status: 200, data: { success: true } }),
    });

    const largeString = "x".repeat(2048); // 2 KB
    const oversizedReq = createMockRequest({
      body: JSON.stringify({ payload: largeString }),
    });

    const res = await handler(oversizedReq);
    expect(res.status).toBe(413);
    const body = await res.json();
    expect(body.error).toMatch(/payload too large|oversized/i);
  });

  it("4. rate limit → 429: rejects requests exceeding rate limit threshold", async () => {
    const handler = createApiHandler({
      schema: testSchema,
      rateLimiter,
      execute: async () => ({ status: 200, data: { success: true } }),
    });

    const validPayload = JSON.stringify({ name: "valid", count: 1 });
    const ip = "192.168.1.100";

    // First 3 requests succeed (limit = 3)
    for (let i = 0; i < 3; i++) {
      const req = createMockRequest({
        body: validPayload,
        headers: { "x-forwarded-for": ip },
      });
      const res = await handler(req);
      expect(res.status).toBe(200);
    }

    // 4th request exceeds limit → 429
    const limitedReq = createMockRequest({
      body: validPayload,
      headers: { "x-forwarded-for": ip },
    });
    const limitedRes = await handler(limitedReq);
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.headers.get("retry-after")).toBeDefined();
    const body = await limitedRes.json();
    expect(body.error.code).toBe("rate_limited");
    expect(body.error.message).toMatch(/too many requests/i);
  });
});

describe("rate limiter hardening (T-087, F-09)", () => {
  const req = (headers: Record<string, string>) => new Request("http://localhost/api/x", { headers });

  it("ignores x-forwarded-for unless TRUST_PROXY=1 (spoofable header)", () => {
    expect(clientIp(req({ "x-forwarded-for": "1.2.3.4" }), {})).toBe("direct");
    expect(clientIp(req({ "x-forwarded-for": "1.2.3.4, 10.0.0.1" }), { TRUST_PROXY: "1" })).toBe("1.2.3.4");
    expect(clientIp(req({ "x-real-ip": "5.6.7.8" }), { TRUST_PROXY: "1" })).toBe("5.6.7.8");
    expect(clientIp(req({}), { TRUST_PROXY: "1" })).toBe("direct");
  });

  it("caps tracked keys and evicts the least recently seen", async () => {
    const limiter = new InMemoryRateLimiter({ windowMs: 60_000, max: 1, maxKeys: 3 });
    for (const k of ["a", "b", "c", "d"]) await limiter.check(k);
    expect(limiter.size).toBe(3);
    // "a" was evicted, so it is allowed again; "d" is still limited.
    expect((await limiter.check("a")).isAllowed).toBe(true);
    expect((await limiter.check("d")).isAllowed).toBe(false);
  });

  it("slides the window with an injected clock", async () => {
    let t = 0;
    const limiter = new InMemoryRateLimiter({ windowMs: 1000, max: 2, now: () => t });
    expect((await limiter.check("k")).isAllowed).toBe(true);
    expect((await limiter.check("k")).isAllowed).toBe(true);
    expect((await limiter.check("k")).isAllowed).toBe(false);
    t = 1001;
    expect((await limiter.check("k")).isAllowed).toBe(true);
  });
});

