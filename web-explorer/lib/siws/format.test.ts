import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { formatSiwsMessage, parseSiwsMessage } from "./format";

describe("client-safe SIWS format module (T-084, F-14)", () => {
  it("has no imports of the database, Node crypto, tweetnacl or server-only code", () => {
    const src = readFileSync(path.join(__dirname, "format.ts"), "utf8");
    const imports = [...src.matchAll(/^\s*import\s[^;]*?from\s+["']([^"']+)["']|^\s*import\s+["']([^"']+)["']/gm)].map(
      (m) => m[1] ?? m[2],
    );
    const forbidden = imports.filter((s) => /(^|\/)db$|^@\/lib\/db|^(node:)?crypto$|^tweetnacl$|^server-only$|nonce-store|verify/.test(s));
    expect(forbidden).toEqual([]);
    expect(src).not.toMatch(/require\(/);
  });

  it("round-trips a multi-line message", () => {
    const data = {
      domain: "localhost:3000",
      address: "AKnL4NNf3DGWZJS6cPknBuEGnVsV4A4m5tgebLHaRSZ9",
      statement: "Sign in to SolanaPilot",
      uri: "http://localhost:3000",
      version: "1",
      nonce: "abc123",
      issuedAt: "2026-11-18T00:00:00.000Z",
    };
    expect(parseSiwsMessage(formatSiwsMessage(data))).toMatchObject(data);
  });
});
