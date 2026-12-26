import * as fs from "node:fs";
import * as path from "node:path";
import { BN, BorshCoder, type Idl } from "@anchor-lang/core";
import { Keypair, PublicKey, Transaction, type Connection } from "@solana/web3.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import idl from "../../idl/solanapilot_registry.json";
import { programDataAddress } from "../deploy/chain";
import { PUBLIC_GENESIS } from "../deploy/target";
import type { DeployTarget } from "../deploy/types";
import { tempFolder } from "../test-support/fakeRun";
import { entryAddress, REGISTRY_PROGRAM_ID, RegistryClient } from "./client";
import { openWallet } from "./wallet";

const coder = new BorshCoder(idl as Idl);
const wallet = Keypair.generate();
const walletPath = path.join(tempFolder("wallet"), "wallet file.json");
fs.writeFileSync(walletPath, JSON.stringify([...wallet.secretKey]));
const target: DeployTarget = { cluster: "devnet", rpcUrl: "https://api.devnet.solana.com/", walletPath, walletAddress: wallet.publicKey.toBase58() };
const programId = Keypair.generate().publicKey.toBase58();
const input = { programId, name: "my_vault", description: "Keeps SOL safe", instructionCount: 2 };

/** The network as this client sees it: it applies signed registry transactions like the program would. */
class FakeNetwork {
  public genesis: string = PUBLIC_GENESIS.devnet;
  public balance = 1_000_000_000;
  public hasRegistry = true;
  public entry: Buffer | undefined;
  public sent: Transaction[] = [];
  public sendError: string | undefined;
  public status: { err: unknown; confirmationStatus: string } | null = { err: null, confirmationStatus: "confirmed" };
  /** false = the transaction is confirmed, but no entry appears. */
  public applies = true;

  public async store(creator: PublicKey, deployments = 0, name = input.name, description = input.description): Promise<void> {
    this.entry = await coder.accounts.encode("ProgramEntry", {
      program_id: new PublicKey(programId), program_name: name, description, instruction_count: 2, creator,
      registered_at: new BN(1), last_updated: new BN(1), generator_version: "1.0.0", deployment_count: new BN(deployments), bump: 255,
    });
  }

  private async apply(raw: Buffer): Promise<string> {
    if (this.sendError) throw new Error(this.sendError);
    const transaction = Transaction.from(raw);
    expect(transaction.verifySignatures()).toBe(true);
    this.sent.push(transaction);
    const [instruction] = transaction.instructions;
    expect(instruction.programId.equals(REGISTRY_PROGRAM_ID)).toBe(true);
    const decoded = coder.instruction.decode(instruction.data);
    const data = decoded?.data as { program_name: string; description: string };
    if (this.applies) await (decoded?.name === "log_deployment" ? this.store(wallet.publicKey, 1) : this.store(wallet.publicKey, 0, data.program_name, data.description));
    return "signature";
  }

  public readonly connection = {
    getGenesisHash: async () => this.genesis,
    getBalance: async () => this.balance,
    getMinimumBalanceForRentExemption: async (bytes: number) => (bytes + 128) * 6960,
    getLatestBlockhash: async () => ({ blockhash: PublicKey.default.toBase58(), lastValidBlockHeight: 10 }),
    getBlockHeight: async () => 11,
    getSignatureStatuses: async () => ({ value: [this.status] }),
    sendRawTransaction: (raw: Buffer) => this.apply(raw),
    getMultipleAccountsInfo: async () => [
      this.hasRegistry ? { executable: true } : null,
      this.entry ? { owner: REGISTRY_PROGRAM_ID, data: this.entry } : null,
    ],
  } as unknown as Connection;
}

let network: FakeNetwork;
let client: RegistryClient;
beforeEach(() => {
  network = new FakeNetwork();
  client = new RegistryClient({ target, version: "1.0.0", connection: network.connection });
});

describe("registering", () => {
  it("sends a signed transaction and reports the entry it read back", async () => {
    const result = await client.register(input);
    expect(result).toEqual({ signature: "signature", entryAddress: entryAddress(programId).toBase58() });
    expect(network.sent).toHaveLength(1);
    expect(await client.find(programId)).toMatchObject({ registeredBy: target.walletAddress, name: "my_vault", description: "Keeps SOL safe" });
  });

  it("records a new deployment", async () => {
    await network.store(wallet.publicKey);
    expect((await client.recordDeployment(programId)).signature).toBe("signature");
    expect((await client.find(programId))?.deployments).toBe(1);
  });

  it("takes over an entry that another wallet made", async () => {
    await network.store(Keypair.generate().publicKey);
    await client.takeOver(input);
    expect((await client.find(programId))?.registeredBy).toBe(target.walletAddress);
  });

  it("proves to the registry who controls the program", async () => {
    await client.register(input);
    await client.recordDeployment(programId);
    await client.takeOver(input);
    const id = new PublicKey(programId);
    for (const { instructions } of network.sent) {
      const accounts = instructions[0].keys.map((key) => key.pubkey.toBase58());
      expect(accounts).toEqual(expect.arrayContaining([programId, programDataAddress(id).toBase58()]));
      expect(instructions[0].keys.filter((key) => key.isSigner).every((key) => key.pubkey.equals(wallet.publicKey))).toBe(true);
    }
  });

  it("knows what it costs", async () => {
    expect(await client.registerCostLamports(false)).toBe((380 + 128) * 6960 + 5000);
    expect(await client.registerCostLamports(true)).toBe(5000);
  });
});

describe("it never says registered when it is not", () => {
  it("a confirmed transaction without an entry is an error", async () => {
    vi.useFakeTimers();
    network.applies = false;
    const result = expect(client.register(input)).rejects.toThrow(/does not show the expected entry/);
    await vi.runAllTimersAsync();
    await result;
    vi.useRealTimers();
  });

  it("a transaction that failed on-chain is an error", async () => {
    network.status = { err: { InstructionError: [0, "Custom"] }, confirmationStatus: "confirmed" };
    await expect(client.register(input)).rejects.toThrow(/refused the transaction/);
  });

  it("a transaction the network never took is an error", async () => {
    network.status = null;
    await expect(client.register(input)).rejects.toThrow(/did not take the transaction in time/);
  });

  it.each([
    ["Allocate: account Address { x } already in use", /already registered/],
    ["Simulation failed. custom program error: 0x1771", /Program name must be snake_case/],
    ["Simulation failed. custom program error: 0xbc2", /older than this extension/],
    ["fetch failed", /did not answer/],
  ])("explains: %s", async (message, text) => {
    network.sendError = message;
    await expect(client.register(input)).rejects.toThrow(text);
  });

  it("says when this network has no registry", async () => {
    network.hasRegistry = false;
    await expect(client.find(programId)).rejects.toThrow(/does not exist on this network/);
  });
});

describe("nothing is sent", () => {
  it.each([
    ["to mainnet", () => void (network.genesis = PUBLIC_GENESIS.mainnet), input],
    ["without enough SOL", () => void (network.balance = 5000), input],
    ["with a description longer than the chain allows", () => undefined, { ...input, description: "ü".repeat(101) }],
    ["with a name the chain refuses", () => undefined, { ...input, name: "My-Vault" }],
    ["with 51 instructions", () => undefined, { ...input, instructionCount: 51 }],
  ])("%s", async (_name, prepare, data) => {
    prepare();
    await expect(client.register(data)).rejects.toThrow();
    expect(network.sent).toHaveLength(0);
  });

  it("accepts exactly the longest values the chain accepts", async () => {
    await client.register({ ...input, name: "a".repeat(50), description: "ü".repeat(100), instructionCount: 50 });
    expect(network.sent).toHaveLength(1);
  });
});

describe("the wallet file", () => {
  it("is refused when it belongs to another address, and errors show nothing of it", () => {
    const other = path.join(tempFolder("wallet"), "w.json");
    for (const content of [JSON.stringify([...Keypair.generate().secretKey]), "[12,34,56", "secret words"]) {
      fs.writeFileSync(other, content);
      try {
        openWallet({ ...target, walletPath: other });
        expect.unreachable();
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("could not be used to sign");
        expect(`${error.message} ${error.stack} ${String(error.cause)}`).not.toContain(content.slice(0, 8));
      }
    }
  });

  it("says that hardware wallets cannot register yet", () => {
    expect(() => openWallet({ ...target, walletPath: "usb://ledger" })).toThrow(/Hardware wallets/);
  });
});
