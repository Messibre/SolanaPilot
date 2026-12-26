/**
 * Unit tests for BUILD and FIX pipeline stages.
 * Tests compiler error parsing, patch application, and what a patch may change. The rounds of a whole run are tested in ../run.test.ts.
 */

import { describe, it, expect } from "vitest";
import { parseCompilerErrors, computeErrorSignature } from "./build";
import { applyPatches, applyPatchToText } from "./fix";
import { ToolRefusedError } from "../../core/errors";
import { LIB, tempFolder, writeProject } from "../../test-support/fakeRun";

describe("BUILD stage error parser and signature", () => {
  it("parses rustc/anchor structured error blocks", () => {
    const rawOutput = `error[E0425]: cannot find value \`system_program\` in this scope
  --> programs/my_vault/src/lib.rs:14:9
   |
14 |         system_program::transfer(cpi_ctx, amount)?;
   |         ^^^^^^^^^^^^^^ not found in this scope

warning: unused variable: \`authority\`
  --> programs/my_vault/src/lib.rs:20:9

error[E0308]: mismatched types
  --> programs/my_vault/src/lib.rs:25:18
   |
25 |         let x: u64 = "wrong";
   |                ---   ^^^^^^^ expected \`u64\`, found \`&str\`

error: aborting due to 2 previous errors`;

    const errors = parseCompilerErrors(rawOutput);
    expect(errors.length).toBe(2);
    expect(errors[0].code).toBe("E0425");
    expect(errors[0].message).toContain("cannot find value");
    expect(errors[0].file).toBe("programs/my_vault/src/lib.rs");
    expect(errors[0].line).toBe(14);
    expect(errors[0].column).toBe(9);

    expect(errors[1].code).toBe("E0308");
    expect(errors[1].message).toContain("mismatched types");

    const sig = computeErrorSignature(errors, rawOutput);
    expect(sig).toContain("[E0425]");
    expect(sig).toContain("SYM"); // normalized value
  });

  it("handles unstructured build failure output", () => {
    const raw = "fatal: cargo binary not found or build failed unexpectedly";
    const errors = parseCompilerErrors(raw);
    expect(errors.length).toBe(1);
    expect(errors[0].message).toContain("cargo binary not found");
  });
});

describe("patches", () => {
  const apply = (content: string, search: string, replace: string) => applyPatchToText(content, { file: LIB, search, replace });

  it("replaces the search text", () => {
    expect(apply("let x: u32 = 10;", "u32", "u64")).toBe("let x: u64 = 10;");
  });

  it("writes a $ in the new text as it is", () => {
    expect(apply("aXb", "X", "$& $1 $$ $`")).toBe("a$& $1 $$ $`b");
  });

  it("refuses a search text that is missing or appears twice", () => {
    expect(() => apply("actual content", "something else", "y")).toThrow(/search pattern not found/);
    expect(() => apply("X X", "X", "Y")).toThrow(/more than once/);
    expect(() => apply("aaa", "aa", "b")).toThrow(/more than once/);
  });

  it("fits a patch with \\n to a file with Windows line ends", () => {
    expect(apply("a\r\nb\r\nc", "a\nb", "x\ny")).toBe("x\r\ny\r\nc");
  });

  it("applies several patches to one file and writes nothing itself", () => {
    const root = tempFolder();
    writeProject(root, { [LIB]: "one two" });
    const patches = [{ file: LIB, search: "one", replace: "1" }, { file: LIB, search: "two", replace: "2" }];
    expect(applyPatches(root, "my_vault", patches)).toEqual([expect.objectContaining({ path: LIB, before: "one two", after: "1 2" })]);
  });

  it.each([".git/config", "Anchor.toml", "programs/my_vault/Cargo.toml", "programs/my_vault/build.rs", "programs/other/src/lib.rs", "../lib.rs"])(
    "refuses to patch %s",
    (file) => {
      expect(() => applyPatches(tempFolder(), "my_vault", [{ file, search: "a", replace: "b" }])).toThrow(ToolRefusedError);
    },
  );
});
