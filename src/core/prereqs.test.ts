import { describe, it, expect } from "vitest";
import {
  parseSemver,
  parseToolVersion,
  checkAnchorVersion,
} from "./prereqs";

describe("core/prereqs", () => {
  describe("parseSemver", () => {
    it("parses standard semver strings", () => {
      expect(parseSemver("1.18.26")).toEqual({ major: 1, minor: 18, patch: 26 });
      expect(parseSemver("0.31.0")).toEqual({ major: 0, minor: 31, patch: 0 });
      expect(parseSemver("0.30.1")).toEqual({ major: 0, minor: 30, patch: 1 });
    });

    it("handles semver with pre-release tags or trailing text", () => {
      expect(parseSemver("0.31.0-alpha.1")).toEqual({ major: 0, minor: 31, patch: 0 });
      expect(parseSemver("2.0.0 (src:00000000)")).toEqual({ major: 2, minor: 0, patch: 0 });
    });

    it("returns null for non-semver strings", () => {
      expect(parseSemver("unknown")).toBeNull();
      expect(parseSemver("")).toBeNull();
    });
  });

  describe("parseToolVersion", () => {
    it("parses solana cli output", () => {
      const output = "solana-cli 1.18.26 (src:00000000; feat:123456789, client:Agave)";
      const parsed = parseToolVersion(output);
      expect(parsed).toEqual({
        raw: output,
        version: "1.18.26",
        semver: { major: 1, minor: 18, patch: 26 },
      });
    });

    it("parses anchor cli output", () => {
      const output = "anchor-cli 0.31.0";
      const parsed = parseToolVersion(output);
      expect(parsed).toEqual({
        raw: output,
        version: "0.31.0",
        semver: { major: 0, minor: 31, patch: 0 },
      });
    });

    it("returns null for empty or unrecognized output", () => {
      expect(parseToolVersion("")).toBeNull();
      expect(parseToolVersion("command not found")).toBeNull();
    });
  });

  describe("checkAnchorVersion", () => {
    it("approves Anchor 1.x (builds SBPF v3, which devnet accepts)", () => {
      const result = checkAnchorVersion("anchor-cli 1.2.2");
      expect(result.supported).toBe(true);
      expect(result.version).toBe("1.2.2");
      expect(result.warning).toBeUndefined();
    });

    it("approves later majors", () => {
      expect(checkAnchorVersion("anchor-cli 2.0.0").supported).toBe(true);
    });

    it("rejects Anchor 0.x, including 0.31/0.32 (SBPF v0, rejected by devnet)", () => {
      for (const v of ["0.30.1", "0.31.0", "0.32.1"]) {
        const result = checkAnchorVersion(`anchor-cli ${v}`);
        expect(result.supported).toBe(false);
        expect(result.version).toBe(v);
        expect(result.warning).toContain("Anchor >= 1.0 is required");
        expect(result.warning).toContain("SBPF v0");
      }
    });

    it("warns when Anchor version cannot be parsed", () => {
      const result = checkAnchorVersion("not a version string");
      expect(result.supported).toBe(false);
      expect(result.warning).toContain("Unable to detect Anchor version");
    });
  });
});
