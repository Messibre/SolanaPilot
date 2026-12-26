import { describe, it, expect } from "vitest";
import { formatRelativeTime, formatVersion } from "./format";

describe("formatRelativeTime", () => {
  it("does not say 0 minutes", () => {
    expect(formatRelativeTime(new Date().toISOString())).toBe("just now");
  });
});

describe("formatVersion (T-091, F-16)", () => {
  it("prefixes exactly one v", () => {
    expect(formatVersion("1.2.3")).toBe("v1.2.3");
    expect(formatVersion("v1.2.3")).toBe("v1.2.3");
    expect(formatVersion("V2.0.0")).toBe("v2.0.0");
    expect(formatVersion("")).toBe("");
  });
});
