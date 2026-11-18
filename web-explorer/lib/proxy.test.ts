import { describe, it, expect, beforeAll } from "vitest";
import { NextRequest, type NextFetchEvent } from "next/server";
import { encode } from "next-auth/jwt";

const SECRET = "unit-test-secret-for-proxy-0123456789abcdef";
const COOKIE = "authjs.session-token";

type ProxyFn = (req: NextRequest, ev: NextFetchEvent) => Promise<Response | undefined>;
let proxy: ProxyFn;
let routeGuard: typeof import("../auth.config").routeGuard;

beforeAll(async () => {
  process.env.AUTH_SECRET = SECRET;
  ({ routeGuard } = await import("../auth.config"));
  proxy = (await import("../proxy")).proxy as unknown as ProxyFn;
});

function req(path: string, cookie?: string): NextRequest {
  // Next adds x-forwarded-proto in front of the proxy; without it Auth.js assumes https and expects the __Secure- cookie.
  const headers: Record<string, string> = { host: "localhost:3000", "x-forwarded-proto": "http" };
  if (cookie !== undefined) headers.cookie = `${COOKIE}=${cookie}`;
  return new NextRequest(new URL(path, "http://localhost:3000"), { headers });
}

async function run(path: string, cookie?: string): Promise<Response> {
  const res = await proxy(req(path, cookie), {} as NextFetchEvent);
  if (!res) throw new Error("proxy returned nothing");
  return res;
}

async function validToken(): Promise<string> {
  return encode({ token: { sub: "user_123", providers: ["solana"] }, secret: SECRET, salt: COOKIE });
}

describe("routeGuard (T-085)", () => {
  it("redirects signed-out profile visits and 401s account APIs", () => {
    expect(routeGuard("/profile", false)).toBe("redirect");
    expect(routeGuard("/profile/settings", false)).toBe("redirect");
    expect(routeGuard("/api/account/identities", false)).toBe("unauthorized");
    expect(routeGuard("/", false)).toBe("allow");
    expect(routeGuard("/profile", true)).toBe("allow");
  });
});

describe("proxy validates the session token, not just the cookie (T-085, F-07)", () => {
  it("no cookie: /profile redirects home with auth_required", async () => {
    const res = await run("/profile");
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/?auth_required=true");
  });

  it("junk cookie: /profile still redirects (regression: cookie presence used to be enough)", async () => {
    const res = await run("/profile", "junk");
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/?auth_required=true");
  });

  it("junk cookie: account API returns 401 JSON", async () => {
    const res = await run("/api/account/identities", "junk");
    expect(res.status).toBe(401);
    expect(((await res.json()) as { error: string }).error).toContain("Unauthorized");
  });

  it("valid Auth.js JWT: /profile passes through with security headers", async () => {
    const res = await run("/profile", await validToken());
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
  });

  it("JWT signed with another secret is rejected", async () => {
    const forged = await encode({ token: { sub: "attacker" }, secret: "some-other-secret-0123456789abcdef", salt: COOKIE });
    const res = await run("/profile", forged);
    expect(res.status).toBe(307);
  });
});

describe("security headers come from the proxy (T-090, F-10)", () => {
  it("every page gets a nonce CSP with no unsafe-inline scripts", async () => {
    const res = await run("/");
    const csp = res.headers.get("Content-Security-Policy") ?? "";
    expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("uses a fresh nonce per request", async () => {
    const a = (await run("/")).headers.get("Content-Security-Policy");
    const b = (await run("/")).headers.get("Content-Security-Policy");
    expect(a).not.toBe(b);
  });

  it("redirects and 401s also carry the security headers", async () => {
    expect((await run("/profile")).headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect((await run("/api/account/identities")).headers.get("X-Frame-Options")).toBe("DENY");
  });
});
