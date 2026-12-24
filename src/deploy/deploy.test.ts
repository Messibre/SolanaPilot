import * as fs from "node:fs";
import * as path from "node:path";
import { PublicKey } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import { ProviderError, ToolRefusedError } from "../core/errors";
import type { ProcessRunner } from "../exec/types";
import { OTHER_WALLET, tempFolder, WALLET } from "../test-support/fakeRun";
import { createChain, parseProgramData } from "./chain";
import { deployProgram, estimateDeploy, requestAirdrop } from "./deployRunner";
import { assertGenesis, parseRpcUrl, PUBLIC_GENESIS, resolveDeployTarget } from "./target";
import type { Chain, DeployTarget } from "./types";

const target: DeployTarget = { cluster: "devnet", rpcUrl: "https://api.devnet.solana.com/", walletPath: "C:\\My Wallets\\dev wallet.json", walletAddress: WALLET };
const chainWith = (part: Partial<Chain> = {}): Chain => ({
  genesisHash: async () => PUBLIC_GENESIS.devnet,
  balanceLamports: async () => 5_000_000_000,
  rentLamports: async (bytes) => bytes * 10,
  programState: async () => undefined,
  ...part,
});

describe("which network", () => {
  it("knows a network by its genesis hash, not its name", () => {
    expect(() => assertGenesis("devnet", PUBLIC_GENESIS.devnet)).not.toThrow();
    expect(() => assertGenesis("localnet", "SomeLocalHash")).not.toThrow();
    for (const [cluster, hash] of [
      ["devnet", PUBLIC_GENESIS.mainnet], ["devnet", PUBLIC_GENESIS.testnet], ["devnet", "Unknown"],
      ["localnet", PUBLIC_GENESIS.mainnet], ["localnet", PUBLIC_GENESIS.testnet], ["localnet", PUBLIC_GENESIS.devnet],
    ] as const) {
      expect(() => assertGenesis(cluster, hash)).toThrow(ToolRefusedError);
    }
  });

  it("refuses a mainnet server whose address contains the word devnet", async () => {
    const runner = vi.fn();
    const settings = { cluster: "devnet" as const, rpcUrl: "https://rpc.example.com/?x=devnet", walletPath: "" };
    const createMainnet = () => chainWith({ genesisHash: async () => PUBLIC_GENESIS.mainnet });
    await expect(resolveDeployTarget({ settings, runner, createChain: createMainnet, cwd: "." })).rejects.toThrow(/mainnet/);
    expect(runner).not.toHaveBeenCalled();
  });

  it("uses this computer only for localnet and https only for devnet", () => {
    expect(parseRpcUrl({ cluster: "localnet", rpcUrl: "" })).toBe("http://127.0.0.1:8899/");
    expect(parseRpcUrl({ cluster: "devnet", rpcUrl: "" })).toBe("https://api.devnet.solana.com/");
    expect(() => parseRpcUrl({ cluster: "localnet", rpcUrl: "https://api.mainnet-beta.solana.com" })).toThrow(ToolRefusedError);
    expect(() => parseRpcUrl({ cluster: "localnet", rpcUrl: "http://127.0.0.1.evil.com:8899" })).toThrow(ToolRefusedError);
    expect(() => parseRpcUrl({ cluster: "devnet", rpcUrl: "http://api.devnet.solana.com" })).toThrow(ToolRefusedError);
    expect(() => parseRpcUrl({ cluster: "devnet", rpcUrl: "https://me:secret@rpc.com" })).toThrow(/password/);
  });

  it("says that the network did not answer, without showing the key in the address", async () => {
    const failing = (async () => Promise.reject(new Error("failed https://rpc.com/?api-key=topsecret123"))) as unknown as typeof fetch;
    const error = await createChain("https://rpc.com/?api-key=topsecret123", failing).genesisHash().catch((err: unknown) => err);
    expect(error).toBeInstanceOf(ProviderError);
    expect(String(error)).not.toContain("topsecret123");
  });

  it.each([
    ["http://127.0.0.1:8899", /solana-test-validator/],
    ["https://api.devnet.solana.com", /internet connection.*later/],
  ])("says what to do when %s does not answer", async (url, advice) => {
    const failing = (async () => Promise.reject(new Error("fetch failed"))) as unknown as typeof fetch;
    await expect(createChain(url, failing).genesisHash()).rejects.toMatchObject({ userMessage: expect.stringMatching(advice) });
  });
});

describe("before a deploy", () => {
  const artifact = () => {
    const soPath = path.join(tempFolder("my project"), "a.so");
    fs.writeFileSync(soPath, "x".repeat(1000));
    return { programName: "a", programId: OTHER_WALLET, soPath, keypairPath: "C:\\My Project\\a-keypair.json" };
  };

  it("counts storage and fees for a first deploy, and only fees for an upgrade", async () => {
    const first = await estimateDeploy(chainWith(), target, artifact());
    const again = await estimateDeploy(chainWith({ programState: async () => ({ upgradeAuthority: WALLET }) }), target, artifact());
    expect(first.costLamports).toBe((45 + 1000) * 10 + 36 * 10 + 4 * 5000);
    expect(again).toMatchObject({ isUpgrade: true, costLamports: 4 * 5000, neededLamports: first.neededLamports });
  });

  it.each([null, OTHER_WALLET])("refuses a program this wallet cannot upgrade (%s)", async (upgradeAuthority) => {
    await expect(estimateDeploy(chainWith({ programState: async () => ({ upgradeAuthority }) }), target, artifact())).rejects.toThrow(ToolRefusedError);
  });

  it("passes paths with spaces as one argument and gives the CLI a private config", async () => {
    let config = "";
    let mode = 0;
    const runner: ProcessRunner = async (_file, args) => {
      const file = args[args.indexOf("--config") + 1];
      config = fs.readFileSync(file, "utf8");
      mode = fs.statSync(file).mode & 0o777;
      expect(args).toContain("C:\\My Project\\a-keypair.json");
      expect(args).toContain(target.walletPath);
      return { exitCode: 0, stdout: JSON.stringify({ programId: OTHER_WALLET, signature: "s" }), stderr: "" };
    };
    const chain = chainWith({ programState: async () => ({ upgradeAuthority: WALLET }) });
    await deployProgram({ target, artifact: artifact(), chain, runner, cwd: "." });
    expect(config).toContain('json_rpc_url: "https://api.devnet.solana.com/"');
    expect(config).not.toContain("mainnet");
    if (process.platform !== "win32") expect(mode).toBe(0o600);
  });

  it("does not ask for an airdrop on a wrong network", async () => {
    const runner = vi.fn();
    const chain = chainWith({ genesisHash: async () => PUBLIC_GENESIS.mainnet });
    await expect(requestAirdrop({ target, chain, runner, cwd: "." }, 2)).rejects.toThrow(ToolRefusedError);
    expect(runner).not.toHaveBeenCalled();
  });
});

describe("reading ProgramData", () => {
  const account = (tag: number, authority?: string) => {
    const data = new Uint8Array(45);
    data[0] = tag;
    if (authority) {
      data[12] = 1;
      data.set(new PublicKey(authority).toBytes(), 13);
    }
    return data;
  };
  it("finds the upgrade authority, a final program, and other accounts", () => {
    expect(parseProgramData(account(3, WALLET))).toEqual({ upgradeAuthority: WALLET });
    expect(parseProgramData(account(3))).toEqual({ upgradeAuthority: null });
    expect(parseProgramData(account(2, WALLET))).toBeUndefined();
    expect(parseProgramData(new Uint8Array(4))).toBeUndefined();
  });
});
