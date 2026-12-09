import { describe, it, expect } from "vitest";
import { BN, BorshAccountsCoder, Program, AnchorProvider, type Idl, type Wallet } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import idlJson from "./idl.json";
import {
  RegistryError,
  decodeRegistryAccounts,
  fetchRegistryEntries,
  registryIdlInfo,
  type ProgramAccountsSource,
  type RawProgramAccount,
} from "./solana";

const idl = idlJson as Idl;
const realCoder = new BorshAccountsCoder(idl);
const ACCOUNT = idl.accounts?.[0]?.name ?? "";

async function encodeEntry(name: string, creator: PublicKey, registeredAt = 1_763_000_000): Promise<RawProgramAccount> {
  // Encoded by Anchor's own coder from the real IDL — no hand-built bytes.
  const data = await realCoder.encode(ACCOUNT, {
    program_id: Keypair.generate().publicKey,
    program_name: name,
    description: `${name} description`,
    instruction_count: 3,
    creator,
    registered_at: new BN(registeredAt),
    last_updated: new BN(registeredAt + 60),
    generator_version: "1.0.0",
    deployment_count: new BN(7),
    bump: 254,
  });
  return { pubkey: Keypair.generate().publicKey, account: { data } };
}

function corrupt(): RawProgramAccount {
  const disc = Uint8Array.from(idl.accounts?.[0]?.discriminator ?? []);
  return {
    pubkey: Keypair.generate().publicKey,
    account: { data: Buffer.concat([Buffer.from(disc), Buffer.from([0xff, 0xff, 0xff, 0x7f, 1])]) },
  };
}

function sourceOf(accounts: RawProgramAccount[]): ProgramAccountsSource & { calls: Array<{ programId: string; bytes: string }> } {
  const calls: Array<{ programId: string; bytes: string }> = [];
  return {
    calls,
    async getProgramAccounts(programId, config) {
      calls.push({ programId: programId.toBase58(), bytes: config.filters[0].memcmp.bytes });
      return accounts;
    },
  };
}

describe("registry decoding (T-082, F-03/F-20/F-23)", () => {
  it("reads program id, account name and discriminator from the IDL", () => {
    const info = registryIdlInfo();
    expect(info.programId.toBase58()).toBe(idl.address);
    expect(info.accountName).toBe(ACCOUNT);
    expect(Array.from(info.discriminator)).toEqual(idl.accounts?.[0]?.discriminator);
  });

  it("decodes accounts encoded by Anchor's coder from the real idl.json", async () => {
    const creator = Keypair.generate().publicKey;
    const accounts = [await encodeEntry("Token Vault", creator, 100), await encodeEntry("Ünïcödé 程序", creator, 200)];
    const result = decodeRegistryAccounts(accounts);
    expect(result.skipped).toBe(0);
    expect(result.entries.map((e) => e.programName)).toEqual(["Ünïcödé 程序", "Token Vault"]);
    expect(result.entries[0].creator).toBe(creator.toBase58());
    expect(result.entries[0].deploymentCount).toBe(7);
    expect(result.entries[0].registeredAt).toBe(new Date(200_000).toISOString());
  });

  it("regression: the old approach (Program coder + hardcoded 'ProgramEntry') cannot decode the same bytes", async () => {
    const wallet = { publicKey: Keypair.generate().publicKey } as unknown as Wallet;
    const provider = new AnchorProvider(new Connection("http://127.0.0.1:1"), wallet, {});
    const program = new Program(idl, provider);
    const account = await encodeEntry("Token Vault", Keypair.generate().publicKey);
    expect(() => program.coder.accounts.decode("ProgramEntry", Buffer.from(account.account.data))).toThrow();
    expect(decodeRegistryAccounts([account]).entries).toHaveLength(1);
  });

  it("skips an undecodable account and reports it, keeping the good rows", async () => {
    const good = await encodeEntry("Escrow Swap", Keypair.generate().publicKey);
    const result = decodeRegistryAccounts([good, corrupt()]);
    expect(result.entries.map((e) => e.programName)).toEqual(["Escrow Swap"]);
    expect(result.skipped).toBe(1);
  });

  it("throws decode_failed when no account can be decoded", () => {
    try {
      decodeRegistryAccounts([corrupt(), corrupt()]);
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(RegistryError);
      expect((err as RegistryError).code).toBe("decode_failed");
    }
  });

  it("returns an empty list (not an error) when the registry has no accounts", () => {
    expect(decodeRegistryAccounts([])).toEqual({ entries: [], skipped: 0 });
  });

  it("queries the IDL program id with the IDL discriminator filter", async () => {
    const src = sourceOf([await encodeEntry("A", Keypair.generate().publicKey)]);
    const result = await fetchRegistryEntries({ source: src });
    expect(result.entries).toHaveLength(1);
    expect(src.calls[0].programId).toBe(idl.address);
    expect(src.calls[0].bytes.length).toBeGreaterThan(0);
  });

  it("maps any RPC failure to rpc_unreachable (typed, not substring-matched)", async () => {
    const src: ProgramAccountsSource = {
      async getProgramAccounts() {
        throw new Error("program account not found in idl decode fetch"); // misleading text on purpose
      },
    };
    await expect(fetchRegistryEntries({ source: src })).rejects.toMatchObject({ code: "rpc_unreachable" });
  });

  it("rejects an IDL without the program-entry account as idl_mismatch", () => {
    const broken = { ...idl, accounts: [] } as Idl;
    expect(() => registryIdlInfo(broken)).toThrow(RegistryError);
    try {
      registryIdlInfo(broken);
    } catch (err) {
      expect((err as RegistryError).code).toBe("idl_mismatch");
    }
  });
});
