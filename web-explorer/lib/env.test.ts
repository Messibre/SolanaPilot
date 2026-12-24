import { describe, it, expect } from "vitest";
import { validateServerEnv, validateClientEnv, checkSetup, googleSiteVerification, siwsExpectations } from "./env";

describe("env validation", () => {
  const validServerEnv = {
    DATABASE_URL: "postgresql://user:pass@localhost:5432/solanapilot",
    AUTH_SECRET: "super-secret-random-auth-token-at-least-32-chars",
    AUTH_GITHUB_ID: "github-client-id-12345",
    AUTH_GITHUB_SECRET: "github-client-secret-67890",
    SOLANA_RPC_URL: "https://api.devnet.solana.com",
    NODE_ENV: "test",
  };

  const validClientEnv = {
    NEXT_PUBLIC_SOLANA_NETWORK: "devnet",
  };

  describe("validateServerEnv", () => {
    it("parses valid server environment variables successfully", () => {
      const parsed = validateServerEnv(validServerEnv);
      expect(parsed.DATABASE_URL).toBe(validServerEnv.DATABASE_URL);
      expect(parsed.AUTH_SECRET).toBe(validServerEnv.AUTH_SECRET);
      expect(parsed.AUTH_GITHUB_ID).toBe(validServerEnv.AUTH_GITHUB_ID);
      expect(parsed.AUTH_GITHUB_SECRET).toBe(validServerEnv.AUTH_GITHUB_SECRET);
      expect(parsed.SOLANA_RPC_URL).toBe("https://api.devnet.solana.com");
      expect(parsed.NODE_ENV).toBe("test");
    });

    it("applies defaults for optional server variables", () => {
      const minimalServerEnv = {
        DATABASE_URL: "postgresql://user:pass@localhost:5432/solanapilot",
        AUTH_SECRET: "super-secret-random-auth-token-at-least-32-chars",
        AUTH_GITHUB_ID: "github-client-id-12345",
        AUTH_GITHUB_SECRET: "github-client-secret-67890",
      };
      const parsed = validateServerEnv(minimalServerEnv);
      expect(parsed.SOLANA_RPC_URL).toBe("https://api.devnet.solana.com");
      expect(parsed.NODE_ENV).toBe("development");
    });

    it("fails fast naming only the missing variables", () => {
      const incompleteEnv = {
        DATABASE_URL: "postgresql://user:pass@localhost:5432/solanapilot",
      };
      expect(() => validateServerEnv(incompleteEnv)).toThrowError(
        /Missing server environment variable\(s\): AUTH_SECRET, AUTH_GITHUB_ID, AUTH_GITHUB_SECRET/,
      );
    });

    it("fails fast naming invalid variables with reasons", () => {
      const invalidEnv = {
        ...validServerEnv,
        DATABASE_URL: "not-a-valid-url",
        SOLANA_RPC_URL: "also-not-a-url",
      };
      expect(() => validateServerEnv(invalidEnv)).toThrowError(
        /Invalid server environment variable\(s\): DATABASE_URL, SOLANA_RPC_URL/,
      );
    });

    it("rejects secrets accidentally named with NEXT_PUBLIC_ prefix", () => {
      const leakyEnv = {
        ...validServerEnv,
        NEXT_PUBLIC_DATABASE_URL: "postgresql://user:pass@localhost:5432/solanapilot",
      };
      expect(() => validateServerEnv(leakyEnv)).toThrowError(
        /Forbidden public secret detected: NEXT_PUBLIC_DATABASE_URL/,
      );
    });
  });

  describe("validateClientEnv", () => {
    it("parses valid client environment variables", () => {
      const parsed = validateClientEnv(validClientEnv);
      expect(parsed.NEXT_PUBLIC_SOLANA_NETWORK).toBe("devnet");
    });

    it("applies sensible defaults when client variables are omitted", () => {
      const parsed = validateClientEnv({});
      expect(parsed.NEXT_PUBLIC_SOLANA_NETWORK).toBe("devnet");
      // The browser never calls the RPC any more (T-083), so no public RPC URL exists.
      expect("NEXT_PUBLIC_SOLANA_RPC_URL" in parsed).toBe(false);
    });

    it("fails fast when NEXT_PUBLIC_SOLANA_NETWORK is not an allowed network", () => {
      expect(() =>
        validateClientEnv({ NEXT_PUBLIC_SOLANA_NETWORK: "mainnet-beta" }),
      ).toThrowError(/Invalid client environment variable\(s\): NEXT_PUBLIC_SOLANA_NETWORK/);
    });
  });

  describe("checkSetup (what the server says when it starts)", () => {
    const good = {
      ...validServerEnv,
      NODE_ENV: "production",
      AUTH_URL: "https://explorer.example.com",
      NEXT_PUBLIC_SITE_URL: "https://explorer.example.com",
      TRUST_PROXY: "1",
    };

    it("is quiet when everything is set", () => {
      expect(checkSetup(good)).toEqual({ errors: [], warnings: [] });
    });

    it.each([
      ["TRUST_PROXY", { TRUST_PROXY: undefined }],
      ["NEXT_PUBLIC_SITE_URL", { NEXT_PUBLIC_SITE_URL: undefined }],
      ["NEXT_PUBLIC_SITE_URL", { NEXT_PUBLIC_SITE_URL: "explorer.example.com" }],
      ["GOOGLE_SITE_VERIFICATION", { GOOGLE_SITE_VERIFICATION: '<meta name="google-site-verification" content="abc" />' }],
      ["DATABASE_URL", { DATABASE_URL: undefined }],
      ["AUTH_GITHUB_ID", { AUTH_GITHUB_ID: undefined }],
    ])("warns about %s", (name, change) => {
      const report = checkSetup({ ...good, ...change });
      expect(report.errors).toEqual([]);
      expect(report.warnings).toHaveLength(1);
      expect(report.warnings[0]).toContain(name);
    });

    it("refuses a secret that others can guess, without printing it", () => {
      for (const AUTH_SECRET of ["short", "your-32-byte-random-auth-secret-string"]) {
        const report = checkSetup({ ...good, AUTH_SECRET });
        expect(report.errors).toHaveLength(1);
        expect(report.errors[0]).not.toContain(AUTH_SECRET);
      }
    });

    it("refuses other networks than devnet", () => {
      expect(checkSetup({ ...good, NEXT_PUBLIC_SOLANA_NETWORK: "mainnet-beta" }).errors).toHaveLength(1);
    });
  });

  it("passes on only a Google Search Console value that is safe to print in the page", () => {
    const value = "rXOxyZounnZasA8Z7oaD3c14JdjS9aKSWvsR1EbUSIQ";
    expect(googleSiteVerification({ GOOGLE_SITE_VERIFICATION: value })).toBe(value);
    for (const bad of [undefined, "", "short", `"><script>${value}`]) {
      expect(googleSiteVerification({ GOOGLE_SITE_VERIFICATION: bad })).toBeUndefined();
    }
    expect(validateServerEnv({ ...validServerEnv, GOOGLE_SITE_VERIFICATION: "" }).AUTH_GITHUB_ID).toBeTruthy();
    expect(() => validateServerEnv({ ...validServerEnv, GOOGLE_SITE_VERIFICATION: "<meta>" })).toThrow(/GOOGLE_SITE_VERIFICATION/);
  });

  describe("siwsExpectations (T-087, F-08)", () => {
    it("derives domain and uri from AUTH_URL", () => {
      expect(siwsExpectations({ AUTH_URL: "https://explorer.example.com/some/path" })).toEqual({
        domain: "explorer.example.com",
        uri: "https://explorer.example.com",
      });
      expect(siwsExpectations({ AUTH_URL: "http://localhost:4123" })).toEqual({
        domain: "localhost:4123",
        uri: "http://localhost:4123",
      });
    });

    it("requires AUTH_URL in production and defaults to localhost in development", () => {
      expect(() => siwsExpectations({ NODE_ENV: "production" })).toThrow(/AUTH_URL must be set/);
      expect(siwsExpectations({ NODE_ENV: "development" })).toEqual({ domain: "localhost:3000", uri: "http://localhost:3000" });
    });

    it("rejects TRUST_PROXY values other than 0/1", () => {
      expect(() => validateServerEnv({ ...validServerEnv, TRUST_PROXY: "yes" })).toThrow(/TRUST_PROXY/);
    });
  });
});
