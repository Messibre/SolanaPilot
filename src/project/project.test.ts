import * as fs from "node:fs";
import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { tempFolder, writeProject } from "../test-support/fakeRun";
import { anchorTomlProgramId, declaredProgramId, programKeypairPath, withAnchorProgramId, withDeclaredProgramId, writeProgramKeypair } from "./programId";
import { listPrograms, prepareProgramFiles, prepareTestFiles } from "./project";

const ID = "4Nd1mBQtrMJVYVfKf2PJy9NZzqD3ChLQ8rGoUibpmwaZ";
const LIB = "programs/a/src/lib.rs";

describe("the program's address", () => {
  it("replaces or adds declare_id!", () => {
    expect(declaredProgramId(withDeclaredProgramId('use x::*;\ndeclare_id!( "111" );\nfn a() {}', ID))).toBe(ID);
    expect(withDeclaredProgramId("use x::*;\n\nfn a() {}", ID)).toBe(`use x::*;\n\ndeclare_id!("${ID}");\n\nfn a() {}`);
  });

  it("updates Anchor.toml and keeps the user's own lines", () => {
    const toml = withAnchorProgramId('[programs.localnet]\na = "old"\nother = "x"\n\n[scripts]\ntest = "mine"\n', "a", ID);
    expect(anchorTomlProgramId(toml, "a")).toBe(ID);
    expect(anchorTomlProgramId(toml, "other")).toBe("x");
    expect(toml).toContain('test = "mine"');
    expect(toml).toContain("[programs.devnet]");
  });

  it("never replaces an existing keypair and keeps a new one private", () => {
    const root = tempFolder();
    writeProgramKeypair(root, "a", Keypair.generate());
    if (process.platform !== "win32") expect(fs.statSync(programKeypairPath(root, "a")).mode & 0o777).toBe(0o600);
    expect(() => writeProgramKeypair(root, "a", Keypair.generate())).toThrow(/EEXIST/);
  });
});

describe("project files", () => {
  const prepare = (root: string) =>
    prepareProgramFiles({ root, programName: "a", description: "d", programId: ID, sources: [{ path: LIB, content: "use x::*;\n" }] });

  it("never points Anchor.toml at mainnet, and keeps an existing project's wallet and scripts", () => {
    const root = tempFolder();
    const created = prepare(root).find((file) => file.path === "Anchor.toml")?.after ?? "";
    expect(created).not.toMatch(/mainnet/i);

    writeProject(root, { "Anchor.toml": '[provider]\ncluster = "localnet"\nwallet = "./mine.json"\n' });
    expect(prepare(root).find((file) => file.path === "Anchor.toml")?.after).toContain('wallet = "./mine.json"');
  });

  it("warns about files that decide what runs on the computer", () => {
    const warned = prepare(tempFolder()).filter((file) => file.warning).map((file) => file.path);
    expect(warned.sort()).toEqual(["Anchor.toml", "Cargo.toml", "programs/a/Cargo.toml"]);
    const tests = prepareTestFiles(tempFolder(), "a", [{ path: "tests/a.ts", content: "x" }]);
    expect(tests.find((file) => file.path === "package.json")?.warning).toBeTruthy();
  });

  it("lists only folders that are programs", () => {
    const root = tempFolder();
    writeProject(root, { "programs/a/Cargo.toml": "", [LIB]: "", "programs/notes/readme.md": "" });
    expect(listPrograms(root)).toEqual(["a"]);
  });
});
