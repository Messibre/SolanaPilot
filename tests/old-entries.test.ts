import * as anchor from "@anchor-lang/core";
import { Program } from "@anchor-lang/core";
import { Keypair, PublicKey } from "@solana/web3.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import idl from "../target/idl/solanapilot_registry.json";
import { PROXY_SO, REGISTRY_ID, entryAddress, programDataAddress, startValidator } from "./support/chain.mjs";

/**
 * tests/fixtures/old-registry-entry.json is an account that the registry program wrote before it
 * checked ownership (binary built from commit 9e8fe93, saved with `solana account --output json`).
 * Its creator never owned PROGRAM_ID. The test loads it into a validator that runs the new program.
 */
const FIXTURE = fileURLToPath(new URL("./fixtures/old-registry-entry.json", import.meta.url));
const REGISTRY_SO = fileURLToPath(new URL("../target/deploy/solanapilot_registry.so", import.meta.url));
const PROGRAM_ID = new PublicKey("E76FcgsUeP3U4UTpBoBkAcHSzAKtGkY4f4Pbca73zXut");
const SQUATTER = "GizK7pnbAp6hNuK6vqyTMxwxf6SsbCj5dYnhHS6kiG6L";

describe("entries written by the old program", () => {
  const owner = Keypair.generate();
  const entry = entryAddress(PROGRAM_ID);
  let validator: Awaited<ReturnType<typeof startValidator>>;
  let program: Program;

  beforeAll(async () => {
    validator = await startValidator({
      port: Number(process.env.OLD_ENTRIES_PORT ?? 19100),
      mint: owner.publicKey,
      args: [
        "--upgradeable-program", REGISTRY_ID.toBase58(), REGISTRY_SO, "none",
        "--upgradeable-program", PROGRAM_ID.toBase58(), PROXY_SO, owner.publicKey.toBase58(),
        "--account", entry.toBase58(), FIXTURE,
      ],
    });
    const provider = new anchor.AnchorProvider(validator.connection, new anchor.Wallet(owner), { commitment: "confirmed" });
    program = new Program(idl as any, provider);
  }, 120_000);

  afterAll(async () => validator?.stop());

  const fetchEntry = () => (program.account as any).programEntry.fetch(entry);

  it("decodes every field of an old entry", async () => {
    const account = await fetchEntry();
    expect(account.programId.toBase58()).toBe(PROGRAM_ID.toBase58());
    expect(account.programName).toBe("squatted_program");
    expect(account.description).toBe("Registered by someone else é");
    expect(account.instructionCount).toBe(6);
    expect(account.creator.toBase58()).toBe(SQUATTER);
    expect(account.registeredAt.toNumber()).toBe(1798102806);
    expect(account.lastUpdated.toNumber()).toBe(1798102810);
    expect(account.generatorVersion).toBe("0.1.0");
    expect(account.deploymentCount.toNumber()).toBe(2);
    expect(account.bump).toBe(254);
  });

  it("lets the upgrade authority reclaim it without changing its size or rent", async () => {
    const recorded = JSON.parse(readFileSync(FIXTURE, "utf8")).account;

    await program.methods
      .reclaimProgramEntry("real_program", "Registered by its owner", 3, "1.0.0")
      .accounts({
        programEntry: entry,
        program: PROGRAM_ID,
        programData: programDataAddress(PROGRAM_ID),
        authority: owner.publicKey,
      })
      .rpc();

    const account = await fetchEntry();
    expect(account.creator.toBase58()).toBe(owner.publicKey.toBase58());
    expect(account.programName).toBe("real_program");
    expect(account.deploymentCount.toNumber()).toBe(0);
    const info = await validator.connection.getAccountInfo(entry);
    expect(info?.data.length).toBe(recorded.space);
    expect(info?.lamports).toBe(recorded.lamports);
  });
});
