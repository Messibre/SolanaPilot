import { describe, it, expect, beforeEach } from "vitest";
import {
  parseProgramsQuery,
  filterPrograms,
  TtlCache,
  queryPrograms,
  type ProgramRecord,
} from "./index";

describe("Explorer Data Layer & Registry Query (T-068)", () => {
  const samplePrograms: ProgramRecord[] = [
    {
      programId: "11111111111111111111111111111111",
      creator: "Auth1111111111111111111111111111111111111111",
      programName: "Token Vault",
      description: "Escrow and vault program",
      version: "1.0.0",
      instructionCount: 1,
      deploymentCount: 3,
      registeredAt: new Date(1000).toISOString(),
      lastDeployed: new Date(1000).toISOString(),
      registryPda: "11111111111111111111111111111111",
      category: "",
    },
    {
      programId: "22222222222222222222222222222222",
      creator: "Auth2222222222222222222222222222222222222222",
      programName: "AMM DEX",
      description: "Automated market maker",
      version: "0.2.0",
      instructionCount: 2,
      deploymentCount: 2,
      registeredAt: new Date(2000).toISOString(),
      lastDeployed: new Date(2000).toISOString(),
      registryPda: "22222222222222222222222222222222",
      category: "",
    },
    {
      programId: "33333333333333333333333333333333",
      creator: "Auth1111111111111111111111111111111111111111",
      programName: "NFT Marketplace",
      description: "Digital asset marketplace",
      version: "1.1.0",
      instructionCount: 3,
      deploymentCount: 1,
      registeredAt: new Date(3000).toISOString(),
      lastDeployed: new Date(3000).toISOString(),
      registryPda: "33333333333333333333333333333333",
      category: "",
    },
  ];

  describe("1. Query Clamping", () => {
    it("clamps pageSize to max 50 when requesting more than 50", () => {
      const parsed = parseProgramsQuery({ pageSize: "100", offset: "0" });
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.data.pageSize).toBe(50);
      }
    });

    it("clamps pageSize to min 1 when requesting 0 or negative", () => {
      const parsed = parseProgramsQuery({ pageSize: "-10", offset: "0" });
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.data.pageSize).toBe(1);
      }
    });

    it("clamps offset to min 0 when negative", () => {
      const parsed = parseProgramsQuery({ pageSize: "20", offset: "-5" });
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.data.offset).toBe(0);
      }
    });

    it("applies default pageSize 20 and offset 0 when omitted", () => {
      const parsed = parseProgramsQuery({});
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.data.pageSize).toBe(20);
        expect(parsed.data.offset).toBe(0);
      }
    });
  });

  describe("2. Bad Pubkeys", () => {
    it("rejects invalid base58 characters in authority filter", () => {
      const parsed = parseProgramsQuery({ authority: "0OIl_invalid_base58!" });
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) {
        expect(parsed.error).toMatch(/invalid.*public key|base58/i);
      }
    });

    it("rejects pubkey that decodes to incorrect byte length (not 32 bytes)", () => {
      const shortKey = "1111";
      const parsedShort = parseProgramsQuery({ authority: shortKey });
      expect(parsedShort.ok).toBe(false);
      if (!parsedShort.ok) {
        expect(parsedShort.error).toMatch(/invalid.*public key|32 bytes/i);
      }
    });
  });

  describe("3. Cache Expiry with Fake Clock", () => {
    let mockTime: number;
    let cache: TtlCache<string, string>;

    beforeEach(() => {
      mockTime = 1_000_000;
      cache = new TtlCache<string, string>({
        ttlMs: 5000,
        now: () => mockTime,
      });
    });

    it("returns cached value before TTL expires", () => {
      cache.set("programs_list", "data_v1");
      mockTime += 2000; // 2s elapsed < 5s TTL
      expect(cache.get("programs_list")).toBe("data_v1");
    });

    it("expires value when TTL is exceeded", () => {
      cache.set("programs_list", "data_v1");
      mockTime += 5001; // 5.001s elapsed > 5s TTL
      expect(cache.get("programs_list")).toBeNull();
    });

    it("resets expiry when updated", () => {
      cache.set("programs_list", "data_v1");
      mockTime += 4000;
      cache.set("programs_list", "data_v2");
      mockTime += 3000; // 3s since reset < 5s TTL
      expect(cache.get("programs_list")).toBe("data_v2");
    });
  });

  describe("4. 'My Programs' (Authority) Filter", () => {
    it("filters programs strictly matching user's linked authority wallet", () => {
      const auth1 = "Auth1111111111111111111111111111111111111111";
      const filtered = filterPrograms(samplePrograms, {
        authority: auth1,
      });

      expect(filtered).toHaveLength(2);
      expect(filtered.every((p) => p.creator === auth1)).toBe(true);
      expect(filtered.map((p) => p.programName)).toEqual(["Token Vault", "NFT Marketplace"]);
    });

    it("returns empty list if authority has no registered programs", () => {
      const unknownAuth = "Auth9999999999999999999999999999999999999999";
      const filtered = filterPrograms(samplePrograms, {
        authority: unknownAuth,
      });

      expect(filtered).toHaveLength(0);
    });
  });

  describe("5. Server-side query (T-083)", () => {
    it("defaults sort to recent and ignores unknown sort values", () => {
      const parsed = parseProgramsQuery({ sort: "drop table" });
      expect(parsed.ok && parsed.data.sort).toBe("recent");
    });

    it("filters, sorts and paginates, with stats over the whole registry", () => {
      const page = queryPrograms(samplePrograms, { pageSize: 2, offset: 0, sort: "name" }, 1);
      expect(page.programs.map((p) => p.programName)).toEqual(["AMM DEX", "NFT Marketplace"]);
      expect(page.total).toBe(3);
      expect(page.skipped).toBe(1);
      expect(page.stats).toEqual({ totalPrograms: 3, totalDeployments: 6, totalInstructions: 6 });
      const next = queryPrograms(samplePrograms, { pageSize: 2, offset: 2, sort: "name" });
      expect(next.programs.map((p) => p.programName)).toEqual(["Token Vault"]);
    });

    it("search matches name, description, program id and creator", () => {
      const page = queryPrograms(samplePrograms, { pageSize: 20, offset: 0, sort: "recent", search: "market" });
      expect(page.programs.map((p) => p.programName)).toEqual(["NFT Marketplace", "AMM DEX"]);
    });
  });
});
