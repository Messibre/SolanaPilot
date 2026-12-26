import * as anchor from "@anchor-lang/core";
import { Program } from "@anchor-lang/core";
import { Keypair, PublicKey, SystemProgram, LAMPORTS_PER_SOL, Transaction, TransactionInstruction } from "@solana/web3.js";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import idl from "../target/idl/solanapilot_registry.json";
import { NON_UPGRADEABLE_PROGRAM_ID, ProgramCli, entryAddress, programDataAddress } from "./support/chain.mjs";

const BIDI_AND_CONTROL = ["\u202E", "\u2066", "\u200F", "\u061C", "\n", "\u0000", "\u001B[2J", "\u0085"];

describe("solanapilot_registry Anchor Tests", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = new Program(idl as any, provider);
  const wallet = provider.wallet.publicKey;
  const payer = (provider.wallet as anchor.Wallet).payer;
  const cli = new ProgramCli(provider.connection.rpcEndpoint, payer);

  /** The upgrade authority of every program that `deploy()` creates. */
  const owner = Keypair.generate();
  const attacker = Keypair.generate();
  const deploy = () => cli.deploy(owner);

  /** A program that no test registers successfully, for tests that expect a refusal. */
  let unregistered: PublicKey;
  /** A program that `owner` registered, for tests that do not change it for others. */
  let registered: PublicKey;

  beforeAll(async () => {
    await fundAccount(owner.publicKey);
    await fundAccount(attacker.publicKey);
    unregistered = await deploy();
    registered = await deploy();
    await register(registered);
  }, 120_000);

  afterAll(() => cli.cleanup());

  async function fundAccount(target: PublicKey, amountLamports = 2 * LAMPORTS_PER_SOL) {
    const tx = new Transaction().add(
      SystemProgram.transfer({ fromPubkey: wallet, toPubkey: target, lamports: amountLamports })
    );
    await provider.sendAndConfirm(tx);
  }

  interface Metadata {
    name?: string;
    description?: string;
    instructions?: number;
    version?: string;
  }
  interface Accounts {
    signer?: Keypair;
    /** The `program` account, when it must differ from the program being registered. */
    account?: PublicKey;
    programData?: PublicKey;
  }

  const metadataArgs = ({ name = "good_name", description = "Valid description", instructions = 5, version = "1.0.0" }: Metadata) =>
    [name, description, instructions, version] as const;

  function register(id: PublicKey, meta: Metadata = {}, { signer = owner, account = id, programData = programDataAddress(account) }: Accounts = {}) {
    return program.methods
      .registerProgram(id, ...metadataArgs(meta))
      .accounts({
        programEntry: entryAddress(id),
        program: account,
        programData,
        creator: signer.publicKey,
        payer: wallet,
        systemProgram: SystemProgram.programId,
      })
      .signers([signer])
      .rpc();
  }

  function reclaim(id: PublicKey, signer: Keypair, meta: Metadata = {}, { account = id, programData = programDataAddress(account) }: Accounts = {}) {
    return program.methods
      .reclaimProgramEntry(...metadataArgs(meta))
      .accounts({ programEntry: entryAddress(id), program: account, programData, authority: signer.publicKey })
      .signers([signer])
      .rpc();
  }

  function update(id: PublicKey, description: string | null, instructions: number | null, { signer = owner, account = id, programData = programDataAddress(account) }: Accounts = {}) {
    return program.methods
      .updateProgramInfo(description, instructions)
      .accounts({ programEntry: entryAddress(id), creator: signer.publicKey, program: account, programData })
      .signers([signer])
      .rpc();
  }

  function logDeployment(id: PublicKey, { signer = owner, account = id, programData = programDataAddress(account) }: Accounts = {}) {
    return program.methods
      .logDeployment()
      .accounts({ programEntry: entryAddress(id), authority: signer.publicKey, program: account, programData })
      .signers([signer])
      .rpc();
  }

  function close(id: PublicKey, signer: Keypair) {
    return program.methods
      .closeProgramEntry()
      .accounts({ programEntry: entryAddress(id), creator: signer.publicKey })
      .signers([signer])
      .rpc();
  }

  const fetchEntry = (id: PublicKey) => (program.account as any).programEntry.fetch(entryAddress(id));
  const entryExists = async (id: PublicKey) => (await provider.connection.getAccountInfo(entryAddress(id))) !== null;

  async function newBlockhash() {
    const current = async () => (await provider.connection.getLatestBlockhash("processed")).blockhash;
    const first = await current();
    while ((await current()) === first) await new Promise((r) => setTimeout(r, 100));
  }

  /** The outcome of a transaction: "succeeded", an Anchor error name, or "already in use". */
  async function outcome(tx: Promise<unknown>): Promise<string> {
    try {
      await tx;
      return "succeeded";
    } catch (err: any) {
      const logs: string[] = err.logs ?? [];
      const code = err.error?.errorCode?.code ?? anchor.AnchorError.parse(logs)?.error.errorCode.code;
      if (code) return code;
      if (logs.some((line) => line.includes("already in use"))) return "already in use";
      throw err;
    }
  }

  it("happy path: registers a program, fetches account and validates all fields", async () => {
    const id = await deploy();

    await register(id, { name: "counter_program", description: "A simple counter on Solana", instructions: 3, version: "0.1.0" });

    const account = await fetchEntry(id);
    expect(account.programId.toBase58()).toBe(id.toBase58());
    expect(account.programName).toBe("counter_program");
    expect(account.description).toBe("A simple counter on Solana");
    expect(account.instructionCount).toBe(3);
    expect(account.creator.toBase58()).toBe(owner.publicKey.toBase58());
    expect(account.generatorVersion).toBe("0.1.0");
    expect(account.deploymentCount.toNumber()).toBe(0);
  });

  describe("register_program validation and boundaries", () => {
    it("accepts max allowed string lengths: name=50, desc=200, version=20, instructions=50", async () => {
      const id = await deploy();
      const max = { name: "a".repeat(50), description: "d".repeat(200), instructions: 50, version: "v".repeat(20) };

      await register(id, max);

      const account = await fetchEntry(id);
      expect(account.programName).toBe(max.name);
      expect(account.description).toBe(max.description);
      expect(account.generatorVersion).toBe(max.version);
      expect(account.instructionCount).toBe(50);
    });

    it("counts the description in bytes: 200 bytes of multibyte text fit, 201 do not", async () => {
      const id = await deploy();
      const description = "é".repeat(98) + "😀"; // 98 * 2 + 4 = 200 bytes

      expect(await outcome(register(id, { description: `${description}a` }))).toBe("DescriptionTooLong");
      await register(id, { description });

      expect((await fetchEntry(id)).description).toBe(description);
    });

    it("rejects name > 50 characters (max+1) with InvalidProgramName", async () => {
      expect(await outcome(register(unregistered, { name: "a".repeat(51) }))).toBe("InvalidProgramName");
    });

    it("rejects non-snake_case or uppercase program names with InvalidProgramName", async () => {
      expect(await outcome(register(unregistered, { name: "Not_Snake_Case" }))).toBe("InvalidProgramName");
    });

    it("rejects description > 200 characters (max+1) with DescriptionTooLong", async () => {
      expect(await outcome(register(unregistered, { description: "d".repeat(201) }))).toBe("DescriptionTooLong");
    });

    it("rejects empty / whitespace description with InvalidDescription", async () => {
      expect(await outcome(register(unregistered, { description: "   " }))).toBe("InvalidDescription");
      expect(await outcome(register(unregistered, { description: "" }))).toBe("InvalidDescription");
    });

    it("rejects instruction count = 0 with InvalidInstructionCount", async () => {
      expect(await outcome(register(unregistered, { instructions: 0 }))).toBe("InvalidInstructionCount");
    });

    it("rejects instruction count = 51 (max+1) with InvalidInstructionCount", async () => {
      expect(await outcome(register(unregistered, { instructions: 51 }))).toBe("InvalidInstructionCount");
    });

    it("rejects generator version > 20 characters (max+1) with GeneratorVersionTooLong", async () => {
      expect(await outcome(register(unregistered, { version: "v".repeat(21) }))).toBe("GeneratorVersionTooLong");
    });

    it("rejects empty generator version with InvalidGeneratorVersion", async () => {
      expect(await outcome(register(unregistered, { version: "  " }))).toBe("InvalidGeneratorVersion");
    });

    it.each(BIDI_AND_CONTROL)("rejects control and bidi characters: %j", async (char) => {
      const text = `abc${char}gpj.exe`;
      expect(await outcome(register(unregistered, { description: text }))).toBe("UnsafeCharacters");
      expect(await outcome(register(unregistered, { version: `1${char}` }))).toBe("UnsafeCharacters");
      expect(await outcome(register(unregistered, { name: `abc${char}` }))).toBe("InvalidProgramName");
      expect(await outcome(update(registered, text, null))).toBe("UnsafeCharacters");
    });

    it("accepts ordinary right-to-left text", async () => {
      await update(registered, "שלום العربية", null);
      expect((await fetchEntry(registered)).description).toBe("שלום العربية");
    });

    it("rejects duplicate registration of the same program ID", async () => {
      const id = await deploy();
      await register(id, { name: "original_prog" });

      expect(await outcome(register(id, { name: "duplicate_prog" }))).toBe("already in use");
      expect((await fetchEntry(id)).programName).toBe("original_prog");
    });
  });

  describe("register_program ownership", () => {
    it("rejects a signer that is not the upgrade authority", async () => {
      expect(await outcome(register(unregistered, {}, { signer: attacker }))).toBe("NotUpgradeAuthority");
      expect(await entryExists(unregistered)).toBe(false);
    });

    it("rejects the attacker's own ProgramData account for someone else's program", async () => {
      const own = await cli.deploy(attacker);
      const programData = programDataAddress(own);
      expect(await outcome(register(unregistered, {}, { signer: attacker, programData }))).toBe("ProgramDataMismatch");
    });

    it("rejects a program account that is not the program_id argument", async () => {
      const own = await cli.deploy(attacker);
      expect(await outcome(register(unregistered, {}, { signer: attacker, account: own }))).toBe("InvalidProgramId");
    });

    it("rejects a random keypair that is not a program", async () => {
      const id = Keypair.generate().publicKey;
      const programData = programDataAddress(registered);
      expect(await outcome(register(id, {}, { programData }))).toBe("InvalidProgramExecutable");
    });

    it("rejects a buffer account, as the program and as the ProgramData account", async () => {
      const buffer = await cli.writeBuffer(attacker);
      const programData = programDataAddress(registered);
      expect(await outcome(register(buffer, {}, { signer: attacker, programData }))).toBe("InvalidProgramExecutable");
      expect(await outcome(register(unregistered, {}, { signer: attacker, programData: buffer }))).toBe("AccountNotProgramData");
    });

    it("rejects system program ID with InvalidProgramId", async () => {
      const programData = programDataAddress(registered);
      expect(await outcome(register(SystemProgram.programId, {}, { programData }))).toBe("InvalidProgramId");
    });

    it("rejects a program of the non-upgradeable loader with InvalidProgramId", async () => {
      const info = await provider.connection.getAccountInfo(NON_UPGRADEABLE_PROGRAM_ID);
      expect(info?.executable).toBe(true);
      expect(info?.owner.toBase58()).toBe("BPFLoader2111111111111111111111111111111111");

      const programData = programDataAddress(registered);
      expect(await outcome(register(NON_UPGRADEABLE_PROGRAM_ID, {}, { programData }))).toBe("InvalidProgramId");
    });

    it("rejects an immutable program, even for its last upgrade authority", async () => {
      const id = await deploy();
      await cli.makeImmutable(id, owner);
      expect(await outcome(register(id))).toBe("NotUpgradeAuthority");
    });

    it("rejects a closed program", async () => {
      const id = await deploy();
      await cli.close(id, owner);
      expect(await outcome(register(id))).toBe("AccountNotInitialized");
    });

    it("rejects the right upgrade authority when it does not sign", async () => {
      const ix = await program.methods
        .registerProgram(unregistered, ...metadataArgs({}))
        .accounts({
          programEntry: entryAddress(unregistered),
          program: unregistered,
          programData: programDataAddress(unregistered),
          creator: owner.publicKey,
          payer: wallet,
          systemProgram: SystemProgram.programId,
        })
        .instruction();
      const unsigned = ix.keys.map((k) => (k.pubkey.equals(owner.publicKey) ? { ...k, isSigner: false } : k));
      const tx = new Transaction().add(new TransactionInstruction({ ...ix, keys: unsigned }));

      expect(await outcome(provider.sendAndConfirm(tx))).toBe("AccountNotSigner");
    });

    it("lets the payer cover the rent, so the upgrade authority needs no SOL", async () => {
      const poorOwner = Keypair.generate();
      const id = await deploy();
      await cli.transfer(id, owner, poorOwner.publicKey);

      await register(id, {}, { signer: poorOwner });

      expect((await fetchEntry(id)).creator.toBase58()).toBe(poorOwner.publicKey.toBase58());
    });

    it("lets a PDA upgrade authority register, update and close through CPI", async () => {
      const proxy = await deploy();
      const [pda] = PublicKey.findProgramAddressSync([Buffer.from("authority")], proxy);
      const id = await deploy();
      await cli.transfer(id, owner, pda);

      /** Sends `ix` through the proxy program, which signs as its PDA. */
      const viaProxy = (ix: TransactionInstruction) => {
        const keys = ix.keys.map((k) => (k.pubkey.equals(pda) ? { ...k, isSigner: false } : k));
        const target = { pubkey: ix.programId, isSigner: false, isWritable: false };
        return provider.sendAndConfirm(
          new Transaction().add(new TransactionInstruction({ programId: proxy, keys: [target, ...keys], data: ix.data }))
        );
      };
      const programAccounts = { programEntry: entryAddress(id), program: id, programData: programDataAddress(id), creator: pda };

      await viaProxy(
        await program.methods
          .registerProgram(id, ...metadataArgs({}))
          .accounts({ ...programAccounts, payer: wallet, systemProgram: SystemProgram.programId })
          .instruction()
      );
      expect((await fetchEntry(id)).creator.toBase58()).toBe(pda.toBase58());

      await viaProxy(await program.methods.updateProgramInfo("By the PDA", null).accounts(programAccounts).instruction());
      expect((await fetchEntry(id)).description).toBe("By the PDA");

      await viaProxy(
        await program.methods.closeProgramEntry().accounts({ programEntry: entryAddress(id), creator: pda }).instruction()
      );
      expect(await entryExists(id)).toBe(false);
    });
  });

  describe("log_deployment", () => {
    it("happy path: creator increments deployment_count", async () => {
      const id = await deploy();
      await register(id);

      await logDeployment(id);
      expect((await fetchEntry(id)).deploymentCount.toNumber()).toBe(1);

      await newBlockhash(); // Otherwise the second transaction can be an exact duplicate of the first.
      await logDeployment(id);
      expect((await fetchEntry(id)).deploymentCount.toNumber()).toBe(2);
    });

    it("rejects non-authority / wrong signer with Unauthorized", async () => {
      expect(await outcome(logDeployment(registered, { signer: attacker }))).toBe("Unauthorized");
    });

    it("rejects another program and another ProgramData account", async () => {
      expect(await outcome(logDeployment(registered, { account: unregistered }))).toBe("InvalidProgramId");
      const programData = programDataAddress(unregistered);
      expect(await outcome(logDeployment(registered, { programData }))).toBe("ProgramDataMismatch");
    });
  });

  describe("update_program_info", () => {
    it("happy path: creator updates description and instruction count", async () => {
      await update(registered, "Updated description text", 8);

      const account = await fetchEntry(registered);
      expect(account.description).toBe("Updated description text");
      expect(account.instructionCount).toBe(8);
    });

    it("rejects non-creator trying to update info with Unauthorized", async () => {
      expect(await outcome(update(registered, "Malicious update", 10, { signer: attacker }))).toBe("Unauthorized");
    });

    it("rejects another program and another ProgramData account", async () => {
      expect(await outcome(update(registered, "x", null, { account: unregistered }))).toBe("InvalidProgramId");
      const programData = programDataAddress(unregistered);
      expect(await outcome(update(registered, "x", null, { programData }))).toBe("ProgramDataMismatch");
    });

    it("rejects an update that changes nothing and leaves last_updated alone", async () => {
      const before = await fetchEntry(registered);
      await new Promise((r) => setTimeout(r, 2500)); // Long enough for the on-chain clock to move.

      expect(await outcome(update(registered, null, null))).toBe("NothingToUpdate");
      expect((await fetchEntry(registered)).lastUpdated.eq(before.lastUpdated)).toBe(true);

      await update(registered, null, 9);
      expect((await fetchEntry(registered)).lastUpdated.gt(before.lastUpdated)).toBe(true);
    });
  });

  describe("reclaim_program_entry", () => {
    it("after a transfer, the old owner is locked out and the new owner takes over", async () => {
      const newOwner = Keypair.generate();
      const id = await deploy();
      await register(id, { name: "old_name", description: "Old text", instructions: 3, version: "0.1.0" });
      await logDeployment(id);
      const before = await fetchEntry(id);
      const rent = await provider.connection.getBalance(entryAddress(id));
      await cli.transfer(id, owner, newOwner.publicKey);

      expect(await outcome(update(id, "Old owner text", null))).toBe("NotUpgradeAuthority");
      expect(await outcome(logDeployment(id))).toBe("NotUpgradeAuthority");
      expect(await outcome(reclaim(id, owner))).toBe("NotUpgradeAuthority");
      expect(await outcome(update(id, "New owner text", null, { signer: newOwner }))).toBe("Unauthorized");

      await new Promise((r) => setTimeout(r, 1500)); // So that a kept registration date is visible.
      const signature = await reclaim(id, newOwner, { name: "new_name", description: "New text", instructions: 7, version: "2.0.0" });

      const after = await fetchEntry(id);
      expect(after.programId.toBase58()).toBe(id.toBase58());
      expect(after.creator.toBase58()).toBe(newOwner.publicKey.toBase58());
      expect(after.programName).toBe("new_name");
      expect(after.description).toBe("New text");
      expect(after.instructionCount).toBe(7);
      expect(after.generatorVersion).toBe("2.0.0");
      expect(after.deploymentCount.toNumber()).toBe(0);
      expect(after.registeredAt.gt(before.registeredAt)).toBe(true);
      expect(after.lastUpdated.eq(after.registeredAt)).toBe(true);
      expect(await provider.connection.getBalance(entryAddress(id))).toBe(rent);

      await provider.connection.confirmTransaction(signature, "confirmed");
      const tx = await provider.connection.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
      const events = [...new anchor.EventParser(program.programId, program.coder).parseLogs(tx?.meta?.logMessages ?? [])];
      expect(events.map((e) => e.name)).toEqual(["programEntryReclaimed"]);
      expect(events[0].data.programId.toBase58()).toBe(id.toBase58());
      expect(events[0].data.previousCreator.toBase58()).toBe(owner.publicKey.toBase58());
      expect(events[0].data.newCreator.toBase58()).toBe(newOwner.publicKey.toBase58());

      await update(id, "New owner text", null, { signer: newOwner });
      expect(await outcome(close(id, owner))).toBe("Unauthorized");
    });

    it("rejects the current creator with AlreadyCreator", async () => {
      expect(await outcome(reclaim(registered, owner))).toBe("AlreadyCreator");
    });

    it("rejects a signer that is not the upgrade authority", async () => {
      expect(await outcome(reclaim(registered, attacker))).toBe("NotUpgradeAuthority");
    });

    it("rejects the attacker's own program and ProgramData account", async () => {
      const own = await cli.deploy(attacker);
      expect(await outcome(reclaim(registered, attacker, {}, { account: own }))).toBe("InvalidProgramId");
      const programData = programDataAddress(own);
      expect(await outcome(reclaim(registered, attacker, {}, { programData }))).toBe("ProgramDataMismatch");
    });

    it("validates the new metadata", async () => {
      const newOwner = Keypair.generate();
      const id = await deploy();
      await register(id);
      await cli.transfer(id, owner, newOwner.publicKey);

      expect(await outcome(reclaim(id, newOwner, { name: "Bad Name" }))).toBe("InvalidProgramName");
      expect(await outcome(reclaim(id, newOwner, { description: "abc\u202E" }))).toBe("UnsafeCharacters");
      expect(await outcome(reclaim(id, newOwner, { instructions: 0 }))).toBe("InvalidInstructionCount");
    });

    it("rejects a program that has no entry", async () => {
      expect(await outcome(reclaim(unregistered, owner))).toBe("AccountNotInitialized");
    });
  });

  describe("close_program_entry", () => {
    it("rejects non-creator trying to close with Unauthorized", async () => {
      expect(await outcome(close(registered, attacker))).toBe("Unauthorized");
    });

    it("happy path: creator closes entry, refunds rent, and second close fails", async () => {
      const id = await deploy();
      await register(id);
      const rent = await provider.connection.getBalance(entryAddress(id));
      const before = await provider.connection.getBalance(owner.publicKey);

      await close(id, owner);

      // The wallet pays the transaction fee, so the creator gets exactly the rent.
      expect(await provider.connection.getBalance(owner.publicKey)).toBe(before + rent);
      expect(await entryExists(id)).toBe(false);
      expect(await outcome(close(id, owner))).toBe("AccountNotInitialized");
    });

    it("lets the creator get the rent back after the program is transferred, immutable or closed", async () => {
      const [transferred, immutable, closed] = [await deploy(), await deploy(), await deploy()];
      for (const id of [transferred, immutable, closed]) await register(id);
      await cli.transfer(transferred, owner, attacker.publicKey);
      await cli.makeImmutable(immutable, owner);
      await cli.close(closed, owner);

      for (const id of [transferred, immutable, closed]) {
        await close(id, owner);
        expect(await entryExists(id)).toBe(false);
      }
    });
  });
});
