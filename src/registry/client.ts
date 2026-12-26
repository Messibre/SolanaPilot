/**
 * The on-chain registry. Every write is confirmed by the network and then read back; only an entry
 * that was read back counts as registered.
 * Boundary constraint: Zero vscode imports allowed.
 */

import { BorshCoder, type Idl } from "@anchor-lang/core";
import { PublicKey, Transaction, TransactionInstruction, type AccountMeta, type Connection } from "@solana/web3.js";
import idl from "../../idl/solanapilot_registry.json";
import type { RegistryEntry, RegistryReceipt, RegistryService } from "../agent/host";
import { ConfigError, ProviderError, RegistryMissingError, SolanaPilotError, ToolCrashedError } from "../core/errors";
import { createConnection, programDataAddress } from "../deploy/chain";
import { assertGenesis } from "../deploy/target";
import type { DeployTarget } from "../deploy/types";
import { redactString } from "../security/redact";
import { registrationSchema, type Registration } from "./validation";
import { openWallet } from "./wallet";

export const REGISTRY_PROGRAM_ID = new PublicKey(idl.address);
const SYSTEM_PROGRAM_ID = new PublicKey("11111111111111111111111111111111");
/** 8 + ProgramEntry::INIT_SPACE in programs/registry/src/lib.rs. */
const ENTRY_BYTES = 380;
const FEE_LAMPORTS = 5_000;
/** Anchor's error AccountNotSigner. */
const ACCOUNT_NOT_SIGNER = 3010;
const POLL_MS = 1_000;
const READ_BACK_ATTEMPTS = 10;

const coder = new BorshCoder(idl as Idl);

type InstructionName = "register_program" | "log_deployment" | "reclaim_program_entry";

interface RawEntry {
  program_id: PublicKey;
  program_name: string;
  description: string;
  creator: PublicKey;
  deployment_count: { toString(): string };
}

export interface RegistryOptions {
  target: DeployTarget;
  /** Version of SolanaPilot, stored with the entry. */
  version: string;
  connection?: Connection;
}

export function entryAddress(programId: string): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from("program"), new PublicKey(programId).toBuffer()], REGISTRY_PROGRAM_ID)[0];
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export class RegistryClient implements RegistryService {
  private readonly connection: Connection;

  constructor(private readonly options: RegistryOptions) {
    this.connection = options.connection ?? createConnection(options.target.rpcUrl);
  }

  public async find(programId: string): Promise<RegistryEntry | undefined> {
    const [registry, entry] = await this.call("read the registry", () =>
      this.connection.getMultipleAccountsInfo([REGISTRY_PROGRAM_ID, entryAddress(programId)]),
    );
    if (!registry?.executable) throw new RegistryMissingError(this.options.target.cluster);
    if (!entry?.owner.equals(REGISTRY_PROGRAM_ID)) return undefined;
    const raw = coder.accounts.decode<RawEntry>("ProgramEntry", entry.data);
    return {
      entryAddress: entryAddress(programId).toBase58(),
      programId: raw.program_id.toBase58(),
      registeredBy: raw.creator.toBase58(),
      name: raw.program_name,
      description: raw.description,
      deployments: Number(raw.deployment_count.toString()),
    };
  }

  public async registerCostLamports(isUpdate: boolean): Promise<number> {
    if (isUpdate) return FEE_LAMPORTS;
    const rent = await this.call("read the storage price", () => this.connection.getMinimumBalanceForRentExemption(ENTRY_BYTES));
    return rent + FEE_LAMPORTS;
  }

  public async register(input: Omit<Registration, "generatorVersion">): Promise<RegistryReceipt> {
    const data = registrationSchema.parse({ ...input, generatorVersion: this.options.version });
    const args = { program_id: new PublicKey(data.programId), ...metadata(data) };
    const signature = await this.send("register_program", data.programId, args, await this.registerCostLamports(false));
    return this.readBack(data.programId, signature, (entry) => entry.name === data.name && entry.description === data.description);
  }

  /** Takes over the entry of a program that this wallet controls and somebody else registered. */
  public async takeOver(input: Omit<Registration, "generatorVersion">): Promise<RegistryReceipt> {
    const data = registrationSchema.parse({ ...input, generatorVersion: this.options.version });
    const signature = await this.send("reclaim_program_entry", data.programId, metadata(data), FEE_LAMPORTS);
    return this.readBack(data.programId, signature, (entry) => entry.name === data.name && entry.description === data.description);
  }

  public async recordDeployment(programId: string): Promise<RegistryReceipt> {
    const before = (await this.find(programId))?.deployments ?? 0;
    const signature = await this.send("log_deployment", programId, {}, FEE_LAMPORTS);
    return this.readBack(programId, signature, (entry) => entry.deployments > before);
  }

  private get wallet(): PublicKey {
    return new PublicKey(this.options.target.walletAddress);
  }

  /** The accounts of an instruction, in the order and with the rights that the IDL says. */
  private accounts(instruction: InstructionName, programId: string): AccountMeta[] {
    const program = new PublicKey(programId);
    const addresses: Record<string, PublicKey> = {
      program_entry: entryAddress(programId),
      program,
      program_data: programDataAddress(program),
      creator: this.wallet,
      authority: this.wallet,
      payer: this.wallet,
      system_program: SYSTEM_PROGRAM_ID,
    };
    const { accounts } = (idl as Idl).instructions.find((i) => i.name === instruction) ?? { accounts: [] };
    return accounts.map((account) => {
      if (!("name" in account) || "accounts" in account) throw new ConfigError("The registry description of this extension is damaged.");
      return { pubkey: addresses[account.name], isWritable: account.writable === true, isSigner: account.signer === true };
    });
  }

  private async send(instruction: InstructionName, programId: string, args: object, costLamports: number): Promise<string> {
    const keys = this.accounts(instruction, programId);
    const { target } = this.options;
    const signer = openWallet(target);
    assertGenesis(target.cluster, await this.call("check the network", () => this.connection.getGenesisHash()));
    const balance = await this.call("read the wallet balance", () => this.connection.getBalance(signer.publicKey));
    if (balance < costLamports) throw new ConfigError("Your wallet does not have enough test SOL left for the registry.");

    const latest = await this.call("prepare the transaction", () => this.connection.getLatestBlockhash());
    const transaction = new Transaction({ feePayer: signer.publicKey, ...latest }).add(
      new TransactionInstruction({ programId: REGISTRY_PROGRAM_ID, keys, data: coder.instruction.encode(instruction, args) }),
    );
    transaction.sign(signer);
    const signature = await this.call("send the transaction", () => this.connection.sendRawTransaction(transaction.serialize()));
    await this.confirm(signature, latest.lastValidBlockHeight);
    return signature;
  }

  /** Asks for the state of the transaction until the network has decided or its time is over. */
  private async confirm(signature: string, lastValidBlockHeight: number): Promise<void> {
    for (;;) {
      const { value } = await this.call("check the transaction", () => this.connection.getSignatureStatuses([signature]));
      const status = value[0];
      if (status?.err) throw new ToolCrashedError(`The registry refused the transaction (${redactString(JSON.stringify(status.err))}).`);
      if (status && status.confirmationStatus !== "processed") return;
      if (!status && (await this.call("check the transaction", () => this.connection.getBlockHeight())) > lastValidBlockHeight) {
        throw new ProviderError("The network did not take the transaction in time. Nothing was registered.", true);
      }
      await sleep(POLL_MS);
    }
  }

  private async readBack(programId: string, signature: string, matches: (entry: RegistryEntry) => boolean): Promise<RegistryReceipt> {
    // Different servers can answer behind one RPC address, and one may be a moment behind.
    for (let attempt = 0; attempt < READ_BACK_ATTEMPTS; attempt++) {
      const entry = await this.find(programId);
      if (entry && entry.registeredBy === this.options.target.walletAddress && matches(entry)) {
        return { signature, entryAddress: entry.entryAddress };
      }
      await sleep(POLL_MS);
    }
    throw new ToolCrashedError(`The transaction ${signature} was confirmed, but the registry does not show the expected entry.`);
  }

  private async call<T>(what: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err: unknown) {
      if (err instanceof SolanaPilotError) throw err;
      throw explain(what, err);
    }
  }
}

function metadata(data: Registration) {
  return { program_name: data.name, description: data.description, instruction_count: data.instructionCount, generator_version: data.generatorVersion };
}

/** Turns an error of the network or the registry program into one sentence. */
function explain(what: string, err: unknown): SolanaPilotError {
  const message = err instanceof Error ? err.message : String(err);
  if (/already in use/.test(message)) return new ConfigError("This program is already registered.");
  const code = /custom program error: 0x([0-9a-f]+)/i.exec(message)?.[1];
  // Our transactions are always signed, so only a registry that expects other accounts can say this.
  if (code && parseInt(code, 16) === ACCOUNT_NOT_SIGNER) {
    return new ConfigError("The registry on this network is older than this extension. Nothing was sent. Try again after the registry was upgraded.");
  }
  const known = code && idl.errors.find((e) => e.code === parseInt(code, 16));
  if (known) return new ToolCrashedError(`The registry refused it: ${known.msg}.`);
  if (/simulation failed/i.test(message)) return new ToolCrashedError(`The registry refused the transaction: ${redactString(message).slice(0, 300)}`);
  return new ProviderError(`Could not ${what}: the Solana network did not answer (${redactString(message).slice(0, 200)}).`, true, err);
}
