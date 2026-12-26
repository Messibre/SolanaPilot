import { describe, it, expect, vi } from "vitest";
import { InMemoryRateLimiter, clientIp, enforceRateLimit, isSameOrigin, readJson } from "./index";

describe("requests that change something", () => {
  it("answers 429 with Retry-After over the limit", async () => {
    const limiter = new InMemoryRateLimiter({ windowMs: 60_000, max: 1 });
    const request = new Request("http://localhost/api/x");
    expect(await enforceRateLimit(request, limiter)).toBeNull();
    const limited = await enforceRateLimit(request, limiter);
    expect(limited?.status).toBe(429);
    expect(Number(limited?.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(((await limited?.json()) as { error: { code: string } }).error.code).toBe("rate_limited");
  });

  it("only accepts account changes from this site", () => {
    const from = (origin?: string) => new Request("http://localhost:3000/x", { method: "POST", headers: origin ? { origin } : {} });
    expect(isSameOrigin(from("http://localhost:3000"))).toBe(true);
    expect(isSameOrigin(from("https://evil.example"))).toBe(false);
    expect(isSameOrigin(from("null"))).toBe(false);
    expect(isSameOrigin(from())).toBe(false);
  });

  it("reads small JSON bodies and stops reading large ones", async () => {
    const body = (text: string) => new Request("http://localhost/x", { method: "POST", body: text });
    expect(await readJson(body('{"a":1}'))).toEqual({ a: 1 });
    expect(await readJson(body("{"))).toBeNull();
    expect(await readJson(new Request("http://localhost/x", { method: "POST" }))).toBeNull();

    let sent = 0;
    const endless = new ReadableStream({
      pull(controller) {
        sent += 1;
        controller.enqueue(new Uint8Array(4096).fill(65));
      },
    });
    const init = { method: "POST", body: endless, duplex: "half" } as RequestInit;
    expect(await readJson(new Request("http://localhost/x", init))).toBeNull();
    expect(sent).toBeLessThan(10);
  });
});

describe("rate limiter hardening (T-087, F-09)", () => {
  const req = (headers: Record<string, string>) => new Request("http://localhost/api/x", { headers });

  it("ignores x-forwarded-for unless TRUST_PROXY=1 (spoofable header)", () => {
    expect(clientIp(req({ "x-forwarded-for": "1.2.3.4" }), {})).toBe("direct");
    expect(clientIp(req({ "x-forwarded-for": "1.2.3.4" }), { TRUST_PROXY: "1" })).toBe("1.2.3.4");
    expect(clientIp(req({ "x-forwarded-for": "1.2.3.4" }), { VERCEL: "1" })).toBe("1.2.3.4");
    expect(clientIp(req({ "x-real-ip": "5.6.7.8" }), { TRUST_PROXY: "1" })).toBe("5.6.7.8");
    expect(clientIp(req({}), { TRUST_PROXY: "1" })).toBe("direct");
  });

  it("a visitor cannot choose their own key: the entry written by the proxy counts", () => {
    const spoofed = req({ "x-forwarded-for": "made-up, 203.0.113.5" });
    expect(clientIp(spoofed, { TRUST_PROXY: "1" })).toBe("203.0.113.5");
  });

  it("counts an IPv6 network of one customer as one client", () => {
    const ip = (value: string) => clientIp(req({ "x-forwarded-for": value }), { TRUST_PROXY: "1" });
    expect(ip("2001:db8:1:2:aaaa::1")).toBe(ip("2001:db8:1:2:bbbb:1:2:3"));
    expect(ip("2001:db8::1")).toBe(ip("2001:db8:0:0:5::"));
    expect(ip("2001:db8:1:2::1")).not.toBe(ip("2001:db8:1:3::1"));
  });

  it("says once in the log that all visitors share one limit", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (let i = 0; i < 3; i++) clientIp(req({ "x-forwarded-for": "1.2.3.4" }), { NODE_ENV: "production" });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("TRUST_PROXY");
    warn.mockRestore();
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

