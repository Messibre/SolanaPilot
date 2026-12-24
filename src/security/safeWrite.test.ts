import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { ToolRefusedError } from "../core/errors";
import { tempFolder, writeProject } from "../test-support/fakeRun";
import { MAX_WRITE_BYTES, readWorkspaceFile, safeWriteFiles } from "./safeWrite";

describe("safeWriteFiles", () => {
  it("creates folders and replaces files", () => {
    const root = tempFolder();
    safeWriteFiles(root, [{ path: "a/b/c.rs", content: "1" }]);
    safeWriteFiles(root, [{ path: "a/b/c.rs", content: "2" }]);
    expect(readWorkspaceFile(root, "a/b/c.rs")).toBe("2");
    expect(fs.readdirSync(path.join(root, "a/b"))).toEqual(["c.rs"]);
  });

  it("does not follow a linked folder, also when the file and its folder do not exist yet", () => {
    const root = tempFolder();
    const outside = tempFolder("outside");
    fs.symlinkSync(outside, path.join(root, "programs"), "junction");
    for (const file of ["programs/x.rs", "programs/new/deep/x.rs"]) {
      expect(() => safeWriteFiles(root, [{ path: file, content: "x" }])).toThrow(ToolRefusedError);
    }
    expect(fs.readdirSync(outside)).toEqual([]);
  });

  it.skipIf(process.platform === "win32")("does not write through a linked file, even one with a missing target", () => {
    const root = tempFolder();
    const outside = path.join(tempFolder("outside"), "new.rs");
    fs.symlinkSync(outside, path.join(root, "lib.rs"));
    expect(() => safeWriteFiles(root, [{ path: "lib.rs", content: "x" }])).toThrow(ToolRefusedError);
    expect(fs.existsSync(outside)).toBe(false);
  });

  it("writes nothing when one of the files is refused", () => {
    const root = tempFolder();
    for (const bad of [{ path: ".github/workflows/a.yml", content: "x" }, { path: "big.rs", content: "x".repeat(MAX_WRITE_BYTES + 1) }]) {
      expect(() => safeWriteFiles(root, [{ path: "ok.rs", content: "x" }, bad])).toThrow(ToolRefusedError);
    }
    expect(fs.readdirSync(root)).toEqual([]);
  });

  it("does not replace a folder", () => {
    const root = tempFolder();
    writeProject(root, { "lib.rs/keep.txt": "x" });
    expect(() => safeWriteFiles(root, [{ path: "lib.rs", content: "x" }])).toThrow(ToolRefusedError);
  });
});
