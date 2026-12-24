import { describe, expect, it } from "vitest";
import type { RunSummary } from "../agent/runContext";
import { MissingKeyError } from "../ai/createClient";
import { AuthError, ConfigError, ProviderTimeoutError, ToolCrashedError } from "../core/errors";
import { ToolNotFoundError } from "../exec/resolveExecutable";
import { errorMessage, resultMessage, whatChanged } from "./results";
import { toolNote, withHelp } from "./toolHelp";

const ID = "4Nd1mBQtrMJVYVfKf2PJy9NZzqD3ChLQ8rGoUibpmwaZ";
const base = {
  outcome: "done", text: "my_vault is ready in your folder.", programName: "my_vault", filesWritten: ["a", "b"], fixRounds: 0,
  usage: { tokens: 0 }, durationMs: 61_000,
} as unknown as RunSummary;
const onDevnet = { ...base, programId: ID, deployed: { programId: ID, cluster: "devnet", signature: "sig" } };
const labels = (summary: RunSummary) => resultMessage(summary).actions.map((item) => item.label);

describe("the end of a run", () => {
  it("offers the next step on the path first", () => {
    expect(labels(base)[0]).toBe("Deploy");
    expect(labels(onDevnet)[0]).toBe("Add to the registry");
    expect(labels({ ...onDevnet, registered: { entryAddress: "e" } })[0]).toBe("Create a web app");
  });

  it("shows an address only when the program is on the network", () => {
    expect(resultMessage({ ...base, programId: ID }).address).toBeUndefined();
    expect(resultMessage(onDevnet).address).toBe(ID);
  });

  it("links to the explorer for devnet only", () => {
    expect(labels(onDevnet)).toContain("Open in Solana Explorer");
    expect(labels({ ...onDevnet, deployed: { programId: ID, cluster: "localnet" } })).not.toContain("Open in Solana Explorer");
  });
});

describe("what an error says", () => {
  it.each<[string, Partial<RunSummary>, string]>([
    ["nothing happened", { filesWritten: [] }, "Your files were not changed. Nothing was deployed."],
    ["one file", { filesWritten: ["a"] }, "1 file was written and stays in your folder. Nothing was deployed."],
    ["the deploy broke off", { deployStarted: true }, "2 files were written and stay in your folder. The deploy had already started, so a part of it may be on the network."],
    ["it is deployed", { deployStarted: true, deployed: { programId: ID, cluster: "devnet" } }, "2 files were written and stay in your folder. The program is on devnet."],
  ])("%s", (_name, part, text) => expect(whatChanged({ ...base, ...part })).toBe(text));

  it.each([
    [new MissingKeyError("gemini"), "setKey"],
    [new AuthError("The key was refused"), "setKey"],
    [new ToolNotFoundError("anchor"), "installHelp"],
    [new ConfigError("Open a folder first."), "openFolder"],
    [new ConfigError("Your wallet has 0 SOL. Get free test SOL at the faucet"), "getSol"],
    [new ToolCrashedError("The program does not build after 3 fixes. First error: x"), "fixBuild"],
    [new ProviderTimeoutError(), "retry"],
  ])("offers a next action: %s", (error, action) => expect(errorMessage(error).actions[0].action).toBe(action));
});

describe("a missing tool", () => {
  it("gets its purpose, and a command only when that helps", () => {
    expect(withHelp({ name: "Anchor", ok: false, text: "not installed" })).toMatchObject({ help: expect.any(String), command: undefined });
    expect(withHelp({ name: "Anchor", ok: false, text: "Anchor >= 1.0 is required" }).command).toMatch(/^avm install \d/);
    expect(withHelp({ name: "Rust", ok: true, text: "1.90.0" })).toEqual({ name: "Rust", ok: true, text: "1.90.0" });
  });

  it("mentions WSL on Windows only", () => {
    expect(toolNote("win32")).toContain("WSL");
    expect(toolNote("linux")).not.toContain("WSL");
  });
});
