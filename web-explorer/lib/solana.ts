import "server-only";
import { BorshAccountsCoder, type Idl } from "@anchor-lang/core";
import { Connection, PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import idlJson from "./idl.json";
import type { ProgramRecord as RegistryProgram, RegistrySnapshot } from "./registry";
import { validateClientEnv, type SolanaNetwork } from "./env";
import type { RegistryErrorCode } from "./registry";
import { shareLoad } from "./shared-load";

export type { RegistryErrorCode };

/**
 * Registry reads (F-03, F-20, F-23).
 *
 * - Program ID, account name and discriminator all come from the IDL (no hardcoded names).
 * - Accounts are decoded one by one with Anchor's coder for the raw IDL; an undecodable account
 *   is skipped and counted, never allowed to fail the whole list.
 * - Failures are typed so the UI can tell "RPC unreachable" (demo data allowed) from
 *   "IDL mismatch" / "decode failed" (demo data NOT allowed: real data exists but is unreadable).
 */

export class RegistryError extends Error {
  readonly code: RegistryErrorCode;

  constructor(code: RegistryErrorCode, message: string, options?: { cause?: unknown }) {
    super(message);
    this.name = "RegistryError";
    this.code = code;
    if (options?.cause !== undefined) {
      (this as { cause?: unknown }).cause = options.cause;
    }
  }
}

export interface RegistryFetchResult {
  entries: RegistryProgram[];
  /** Accounts that matched the discriminator but could not be decoded. */
  skipped: number;
}

export interface RawProgramAccount {
  pubkey: PublicKey | string;
  account: { data: Uint8Array };
}

/** Minimal RPC surface we need; lets tests inject a recorded/encoded response. */
export interface ProgramAccountsSource {
  getProgramAccounts(
    programId: PublicKey,
    config: { filters: Array<{ memcmp: { offset: number; bytes: string } }>; commitment: "confirmed" },
  ): Promise<ReadonlyArray<RawProgramAccount>>;
}

/** The full RPC surface of the live registry read. */
export interface RegistryRpc extends ProgramAccountsSource {
  getGenesisHash(): Promise<string>;
}

/** The genesis hash is the identity of a network, whatever the RPC address looks like. */
const GENESIS = {
  mainnet: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
  devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
  testnet: "4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY",
} as const;

function isExpectedNetwork(hash: string, network: SolanaNetwork): boolean {
  if (network === "devnet") return hash === GENESIS.devnet;
  return !Object.values<string>(GENESIS).includes(hash);
}

const DEFAULT_RPC_URL = "https://api.devnet.solana.com";
const RPC_TIMEOUT_MS = 10_000;

interface RegistryIdlInfo {
  idl: Idl;
  programId: PublicKey;
  accountName: string;
  discriminator: Uint8Array;
}

const REQUIRED_FIELDS = [
  "program_id",
  "program_name",
  "description",
  "instruction_count",
  "creator",
  "registered_at",
  "last_updated",
  "generator_version",
  "deployment_count",
] as const;

/** Reads program id, the registry account name and its discriminator from an IDL. */
export function registryIdlInfo(idl: Idl = idlJson as Idl): RegistryIdlInfo {
  const account = idl.accounts?.find((a) => {
    const def = idl.types?.find((t) => t.name === a.name);
    if (!def || def.type.kind !== "struct" || !Array.isArray(def.type.fields)) return false;
    const names = new Set(
      (def.type.fields as Array<{ name?: string }>).map((f) => (typeof f === "object" ? f.name : undefined)),
    );
    return REQUIRED_FIELDS.every((f) => names.has(f));
  });
  if (!account) {
    throw new RegistryError("idl_mismatch", "The registry IDL has no account with the expected program-entry fields.");
  }
  let programId: PublicKey;
  try {
    programId = new PublicKey(idl.address);
  } catch (cause) {
    throw new RegistryError("idl_mismatch", "The registry IDL has no valid program address.", { cause });
  }
  return { idl, programId, accountName: account.name, discriminator: Uint8Array.from(account.discriminator) };
}

function toNumber(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  if (value && typeof value === "object" && "toString" in value) {
    const parsed = Number(String(value));
    if (Number.isFinite(parsed)) return parsed;
  }
  throw new Error("not a number");
}

function toIsoFromUnixSeconds(value: unknown): string {
  return new Date(toNumber(value) * 1000).toISOString();
}

function asBase58(value: unknown): string {
  if (value instanceof PublicKey) return value.toBase58();
  if (value && typeof value === "object" && "toBase58" in value && typeof value.toBase58 === "function") {
    return String(value.toBase58());
  }
  throw new Error("not a public key");
}

/** Text from the chain is written by strangers: control and direction characters could disguise it. */
function asString(value: unknown): string {
  if (typeof value !== "string") throw new Error("not a string");
  return value.replace(/[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu, " ").trim();
}

/**
 * Decodes raw registry accounts. Each account is decoded on its own; failures are counted in
 * `skipped`. Throws `decode_failed` only when there were accounts and none could be decoded.
 */
export function decodeRegistryAccounts(
  accounts: ReadonlyArray<RawProgramAccount>,
  info: RegistryIdlInfo = registryIdlInfo(),
): RegistryFetchResult {
  const coder = new BorshAccountsCoder(info.idl);
  const entries: RegistryProgram[] = [];
  let skipped = 0;

  for (const { pubkey, account } of accounts) {
    try {
      const d = coder.decode<Record<string, unknown>>(info.accountName, Buffer.from(account.data));
      entries.push({
        programId: asBase58(d.program_id),
        programName: asString(d.program_name),
        description: asString(d.description),
        instructionCount: toNumber(d.instruction_count),
        deploymentCount: toNumber(d.deployment_count),
        creator: asBase58(d.creator),
        registeredAt: toIsoFromUnixSeconds(d.registered_at),
        version: asString(d.generator_version),
        registryPda: typeof pubkey === "string" ? pubkey : pubkey.toBase58(),
        lastDeployed: toIsoFromUnixSeconds(d.last_updated),
      });
    } catch {
      skipped += 1;
    }
  }

  if (accounts.length > 0 && entries.length === 0) {
    throw new RegistryError(
      "decode_failed",
      `None of the ${accounts.length} registry account(s) could be decoded with the bundled IDL.`,
    );
  }

  entries.sort((a, b) => new Date(b.registeredAt).getTime() - new Date(a.registeredAt).getTime());
  return { entries, skipped };
}

/** Server-side RPC endpoint. NEXT_PUBLIC_SOLANA_RPC_URL is no longer used: the browser never calls the RPC. */
function getRpcUrl(): string {
  return process.env.SOLANA_RPC_URL || DEFAULT_RPC_URL;
}

function cacheTtlMs(): number {
  const raw = Number(process.env.REGISTRY_CACHE_TTL_MS);
  return Number.isFinite(raw) && raw >= 0 ? raw : 30_000;
}

/** Reads and decodes all registry accounts, without a cache. */
export async function fetchRegistryEntries(options: { source: ProgramAccountsSource }): Promise<RegistryFetchResult> {
  const info = registryIdlInfo();
  let accounts: ReadonlyArray<RawProgramAccount>;
  try {
    accounts = await options.source.getProgramAccounts(info.programId, {
      filters: [{ memcmp: { offset: 0, bytes: bs58.encode(info.discriminator) } }],
      commitment: "confirmed",
    });
  } catch (cause) {
    throw new RegistryError("rpc_unreachable", "The Solana RPC endpoint could not be reached.", { cause });
  }
  return decodeRegistryAccounts(accounts, info);
}

/**
 * The live registry read. The network is checked once by its genesis hash, so the explorer never shows
 * entries of another network as devnet. Results and failures are shared between requests. When the
 * network stops answering, the last good read is served, marked as stale.
 */
export function createRegistryReader(options: {
  rpc: RegistryRpc;
  network: SolanaNetwork;
  cacheMs: number;
  now?: () => number;
}): () => Promise<RegistrySnapshot> {
  const { rpc, network, cacheMs, now = Date.now } = options;
  let networkChecked = false;
  let lastGood: RegistrySnapshot | undefined;

  async function read(): Promise<RegistrySnapshot> {
    if (!networkChecked) {
      const hash = await rpc.getGenesisHash().catch((cause: unknown) => {
        throw new RegistryError("rpc_unreachable", "The Solana RPC endpoint could not be reached.", { cause });
      });
      if (!isExpectedNetwork(hash, network)) {
        throw new RegistryError("wrong_network", `SOLANA_RPC_URL is not a ${network} endpoint.`);
      }
      networkChecked = true;
    }
    const result = await fetchRegistryEntries({ source: rpc });
    lastGood = { ...result, readAt: new Date(now()).toISOString(), isStale: false };
    return lastGood;
  }

  const shared = shareLoad(read, { okMs: cacheMs, errorMs: Math.min(cacheMs, 10_000), now });
  return () =>
    shared().catch((err: unknown) => {
      if (lastGood && err instanceof RegistryError && err.code === "rpc_unreachable") return { ...lastGood, isStale: true };
      throw err;
    });
}

let defaultReader: (() => Promise<RegistrySnapshot>) | undefined;

/** The registry as this server sees it (cached for 30 s per instance; REGISTRY_CACHE_TTL_MS overrides). */
export function readRegistry(): Promise<RegistrySnapshot> {
  defaultReader ??= createRegistryReader({
    rpc: new Connection(getRpcUrl(), {
      commitment: "confirmed",
      disableRetryOnRateLimit: true,
      fetch: (url, init) => fetch(url as string, { ...(init as RequestInit), signal: AbortSignal.timeout(RPC_TIMEOUT_MS) }) as never,
    }),
    network: validateClientEnv().NEXT_PUBLIC_SOLANA_NETWORK,
    cacheMs: cacheTtlMs(),
  });
  return defaultReader();
}
