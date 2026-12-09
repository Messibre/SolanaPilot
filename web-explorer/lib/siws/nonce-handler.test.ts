import { describe, it, expect, vi } from "vitest";
import { createNonceHandler } from "./nonce-handler";
import { InMemoryNonceStore, type NonceStore } from "./nonce-store";
import { InMemoryRateLimiter } from "@/lib/http";

const req = () => new Request("http://localhost/api/auth/nonce");

describe("nonce route handler (T-087, F-09)", () => {
  it("returns a nonce from the store", async () => {
    const handler = createNonceHandler({
      store: new InMemoryNonceStore(),
      limiter: new InMemoryRateLimiter({ windowMs: 60_000, max: 5 }),
    });
    const res = await handler(req());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { nonce: string; expiresAt: string };
    expect(body.nonce).toMatch(/^[0-9a-f]{32}$/);
  });

  it("DB down -> 503 auth_unavailable (no silent in-memory fallback) and a log line", async () => {
    const failing: NonceStore = {
      createNonce: async () => {
        throw new Error("connect ECONNREFUSED");
      },
      consumeNonce: async () => "not_found",
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const handler = createNonceHandler({ store: failing, limiter: new InMemoryRateLimiter({ windowMs: 60_000, max: 5 }) });
    const res = await handler(req());
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      error: { code: "auth_unavailable", message: "Sign-in is temporarily unavailable." },
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("auth_unavailable"));
    warn.mockRestore();
  });

  it("rate limits with the shared limiter", async () => {
    const handler = createNonceHandler({
      store: new InMemoryNonceStore(),
      limiter: new InMemoryRateLimiter({ windowMs: 60_000, max: 2 }),
    });
    expect((await handler(req())).status).toBe(200);
    expect((await handler(req())).status).toBe(200);
    const limited = await handler(req());
    expect(limited.status).toBe(429);
    expect(((await limited.json()) as { error: { code: string } }).error.code).toBe("rate_limited");
  });
});
