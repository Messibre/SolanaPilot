#!/usr/bin/env node
/**
 * Rehearses the registry upgrade on a private local validator, with real programs.
 *
 * Usage: node tests/upgrade-rehearsal.mjs <old.so> [new.so]
 *
 * 1. Loads old.so at the registry address and runs each ownership attack. Every attack must succeed.
 * 2. Upgrades to new.so in place. Old entries must keep their exact bytes, every attack must be
 *    refused, and the real owner must be able to take over the squatted entry.
 * 3. Rolls back to old.so. Every entry must still be readable and usable.
 *
 * With only old.so, it stops after step 1. Exit code 0 means that every line printed "ok".
 */
import { readFileSync } from "node:fs";
import anchor from "@anchor-lang/core";
import { Keypair, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";
import {
  NON_UPGRADEABLE_PROGRAM_ID, ProgramCli, REGISTRY_ID, buildProxy, entryAddress, programDataAddress, startValidator,
} from "./support/chain.mjs";

const [oldSo, newSo] = process.argv.slice(2);
if (!oldSo) {
  console.error("usage: node tests/upgrade-rehearsal.mjs <old.so> [new.so]");
  process.exit(2);
}

const idl = JSON.parse(readFileSync(new URL("../idl/solanapilot_registry.json", import.meta.url), "utf8"));
const coder = new anchor.BorshCoder(idl);
const [payer, maintainer, owner, newOwner, attacker] = Array.from({ length: 5 }, () => Keypair.generate());

let failures = 0;
/** Prints one result line. `want` is "accepted" or an error code. */
function report(label, got, want) {
  const ok = got === want;
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}: ${got}${ok ? "" : ` (expected ${want})`}`);
}

await buildProxy();
const validator = await startValidator({
  port: Number(process.env.REHEARSAL_PORT ?? 18999),
  mint: payer.publicKey,
  args: ["--upgradeable-program", REGISTRY_ID.toBase58(), oldSo, maintainer.publicKey.toBase58()],
});
const { connection } = validator;
const cli = new ProgramCli(validator.url, payer);

/** Sends one registry instruction. Returns "accepted" or the error name. */
async function send(name, args, keys, signers) {
  const data = coder.instruction.encode(name, args);
  const tx = new Transaction().add(new TransactionInstruction({ programId: REGISTRY_ID, keys, data }));
  try {
    await sendAndConfirmTransaction(connection, tx, [payer, ...signers], { commitment: "confirmed" });
    return "accepted";
  } catch (err) {
    const parsed = anchor.AnchorError.parse(err.logs ?? []);
    if (parsed) return parsed.error.errorCode.code;
    if (/already in use/.test((err.logs ?? []).join("\n"))) return "already in use";
    throw err;
  }
}

const key = (pubkey, isSigner = false, isWritable = false) => ({ pubkey, isSigner, isWritable });
const metadata = (description = "Totally the real thing") => ({
  program_name: "real_program", description, instruction_count: 1, generator_version: "1.0.0",
});
const oldRegister = (id, who, description) =>
  send("register_program", { program_id: id, ...metadata(description) },
    [key(entryAddress(id), false, true), key(who.publicKey, true, true), key(SystemProgram.programId)], [who]);
const oldUpdate = (id, who, description, count) =>
  send("update_program_info", { new_description: description, new_instruction_count: count },
    [key(entryAddress(id), false, true), key(who.publicKey, true)], [who]);
const oldLog = (id, who) =>
  send("log_deployment", {}, [key(entryAddress(id), false, true), key(who.publicKey, true)], [who]);
const close = (id, who) =>
  send("close_program_entry", {}, [key(entryAddress(id), false, true), key(who.publicKey, true, true)], [who]);

const ownership = (id, programData = programDataAddress(id)) => [key(id), key(programData)];
const newRegister = (id, who, description, programData) =>
  send("register_program", { program_id: id, ...metadata(description) },
    [key(entryAddress(id), false, true), ...ownership(id, programData), key(who.publicKey, true),
      key(payer.publicKey, true, true), key(SystemProgram.programId)], [who]);
const newUpdate = (id, who, description, count) =>
  send("update_program_info", { new_description: description, new_instruction_count: count },
    [key(entryAddress(id), false, true), key(who.publicKey, true), ...ownership(id)], [who]);
const reclaim = (id, who) =>
  send("reclaim_program_entry", metadata("Reclaimed by its owner"),
    [key(entryAddress(id), false, true), ...ownership(id), key(who.publicKey, true)], [who]);

const raw = async (id) => (await connection.getAccountInfo(entryAddress(id), "confirmed"))?.data;
const decode = async (id) => coder.accounts.decode("ProgramEntry", await raw(id));

/** Deploys the programs that the attacks target. */
async function deployTargets() {
  for (const k of [maintainer, owner, newOwner, attacker]) {
    const tx = new Transaction().add(
      SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: k.publicKey, lamports: 5e9 }));
    await sendAndConfirmTransaction(connection, tx, [payer], { commitment: "confirmed" });
  }
  const closed = await cli.deploy(owner);
  await cli.close(closed, owner);
  return {
    "a program owned by someone else": await cli.deploy(owner),
    "an immutable program": await cli.deploy(owner, { final: true }),
    "a closed program": closed,
    "a buffer account": await cli.writeBuffer(owner),
    "a random keypair": Keypair.generate().publicKey,
    "a non-upgradeable program": NON_UPGRADEABLE_PROGRAM_ID,
  };
}

async function main() {
  console.log(`== Old program: ${oldSo}`);
  const targets = await deployTargets();
  for (const [label, id] of Object.entries(targets)) {
    report(`attacker registers ${label}`, await oldRegister(id, attacker), "accepted");
  }
  const victim = targets["a program owned by someone else"];
  report("the real owner then registers that program", await oldRegister(victim, owner), "already in use");

  const honest = await cli.deploy(owner);
  report("owner registers a program", await oldRegister(honest, owner, "Honest entry"), "accepted");
  await cli.transfer(honest, owner, newOwner.publicKey);
  report("old owner updates it after a transfer", await oldUpdate(honest, owner, "Old owner text", null), "accepted");
  report("old owner logs a deployment after a transfer", await oldLog(honest, owner), "accepted");
  report("text with a bidi override", await oldUpdate(honest, owner, "abc\u202Egpj.exe", null), "accepted");
  report("text with a control character", await oldUpdate(honest, owner, "abc\u001b[2J", null), "accepted");
  const before = (await decode(honest)).last_updated;
  await new Promise((r) => setTimeout(r, 2500));
  report("update with nothing to change", await oldUpdate(honest, owner, null, null), "accepted");
  report("that empty update moved last_updated", String((await decode(honest)).last_updated.gt(before)), "true");
  if (!newSo) return;

  const entries = [...Object.values(targets), honest];
  const oldBytes = await Promise.all(entries.map(raw));

  console.log(`== Upgraded in place: ${newSo}`);
  await cli.deploy(maintainer, { so: newSo, programId: REGISTRY_ID });
  const same = await Promise.all(entries.map(async (id, i) => (await raw(id)).equals(oldBytes[i])));
  report(`${entries.length} old entries keep their exact bytes`, String(same.every(Boolean)), "true");
  report("an old entry decodes with the new IDL", (await decode(victim)).creator.toBase58(), attacker.publicKey.toBase58());

  const fresh = await cli.deploy(owner);
  report("old client registers", await oldRegister(fresh, owner), "InvalidProgramExecutable");
  report("old client updates", await oldUpdate(honest, owner, "x", null), "AccountNotEnoughKeys");
  report("old client logs a deployment", await oldLog(honest, owner), "AccountNotEnoughKeys");
  report("attacker registers a program owned by someone else", await newRegister(fresh, attacker), "NotUpgradeAuthority");
  report("the real owner registers it", await newRegister(fresh, owner), "accepted");
  report("old owner updates after a transfer", await newUpdate(honest, owner, "x", null), "NotUpgradeAuthority");
  report("new owner reclaims the transferred entry", await reclaim(honest, newOwner), "accepted");
  report("attacker updates the squatted entry", await newUpdate(victim, attacker, "x", null), "NotUpgradeAuthority");
  report("real owner reclaims the squatted entry", await reclaim(victim, owner), "accepted");
  report("the reclaimed entry has the real owner", (await decode(victim)).creator.toBase58(), owner.publicKey.toBase58());
  report("attacker closes the entry it lost", await close(victim, attacker), "Unauthorized");
  report("old client closes its own old entry", await close(targets["a random keypair"], attacker), "accepted");

  console.log(`== Rolled back: ${oldSo}`);
  await cli.deploy(maintainer, { so: oldSo, programId: REGISTRY_ID });
  report("the reclaimed entry still decodes", (await decode(victim)).creator.toBase58(), owner.publicKey.toBase58());
  report("the owner updates it with an old client", await oldUpdate(victim, owner, "After rollback", 2), "accepted");
}

try {
  await main();
} finally {
  cli.cleanup();
  await validator.stop();
}
console.log(failures ? `${failures} check(s) FAILED` : "all checks ok");
// web3.js keeps reconnecting its websocket to the stopped validator, so exit explicitly.
process.exit(failures ? 1 : 0);
