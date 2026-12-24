/**
 * The on-chain registry. Every write is confirmed by the network and then read back; only an entry
 * that was read back counts as registered.
 * Boundary constraint: Zero vscode imports allowed.
 */

import { BorshCoder, type Idl } from "@anchor-lang/core";
import { PublicKey, Transaction, TransactionInstruction, type AccountMeta, type Connection } from "@solana/web3.js";
import idl from "../../idl/solanapilot_registry.json";
import type { RegistryEntry, RegistryReceipt, RegistryService } from "../agent/host";
import { ConfigError, ProviderError, SolanaPilotError, ToolCrashedError } from "../core/errors";
import { createConnection } from "../deploy/chain";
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
const POLL_MS = 1_000;
const READ_BACK_ATTEMPTS = 10;

const coder = new BorshCoder(idl as Idl);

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
    if (!registry?.executable) throw new ConfigError(`The public registry does not exist on this network (${this.options.target.cluster}).`);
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
    const signature = await this.send(
      "register_program",
      {
        program_id: new PublicKey(data.programId),
        program_name: data.name,
        description: data.description,
        instruction_count: data.instructionCount,
        generator_version: data.generatorVersion,
      },
      [
        { pubkey: entryAddress(data.programId), isWritable: true, isSigner: false },
        { pubkey: this.wallet, isWritable: true, isSigner: true },
        { pubkey: SYSTEM_PROGRAM_ID, isWritable: false, isSigner: false },
      ],
      await this.registerCostLamports(false),
    );
    return this.readBack(data.programId, signature, (entry) => entry.name === data.name && entry.description === data.description);
  }

  public async recordDeployment(programId: string): Promise<RegistryReceipt> {
    const before = (await this.find(programId))?.deployments ?? 0;
    const signature = await this.send(
      "log_deployment",
      {},
      [
        { pubkey: entryAddress(programId), isWritable: true, isSigner: false },
        { pubkey: this.wallet, isWritable: false, isSigner: true },
      ],
      FEE_LAMPORTS,
    );
    return this.readBack(programId, signature, (entry) => entry.deployments > before);
  }

  private get wallet(): PublicKey {
    return new PublicKey(this.options.target.walletAddress);
  }

  private async send(instruction: string, args: object, keys: AccountMeta[], costLamports: number): Promise<string> {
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

/** Turns an error of the network or the registry program into one sentence. */
function explain(what: string, err: unknown): SolanaPilotError {
  const message = err instanceof Error ? err.message : String(err);
  if (/already in use/.test(message)) return new ConfigError("This program is already registered.");
  const code = /custom program error: 0x([0-9a-f]+)/i.exec(message)?.[1];
  const known = code && idl.errors.find((e) => e.code === parseInt(code, 16));
  if (known) return new ToolCrashedError(`The registry refused it: ${known.msg}.`);
  if (/simulation failed/i.test(message)) return new ToolCrashedError(`The registry refused the transaction: ${redactString(message).slice(0, 300)}`);
  return new ProviderError(`Could not ${what}: the Solana network did not answer (${redactString(message).slice(0, 200)}).`, true, err);
}
