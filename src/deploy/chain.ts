/**
 * Network calls for deploying, over @solana/web3.js, with a time limit on every request.
 * Boundary constraint: Zero vscode imports allowed.
 */

import { Connection, PublicKey } from "@solana/web3.js";
import { ProviderError } from "../core/errors";
import { redactString } from "../security/redact";
import { LOOPBACK_HOSTS } from "./target";
import type { Chain, ProgramState } from "./types";

const RPC_TIMEOUT_MS = 15_000;
export const UPGRADEABLE_LOADER_ID = "BPFLoaderUpgradeab1e11111111111111111111111";

/** A connection whose requests end after RPC_TIMEOUT_MS and never follow a redirect to another host. */
export function createConnection(rpcUrl: string, fetchFn: typeof fetch = fetch): Connection {
  return new Connection(rpcUrl, {
    commitment: "confirmed",
    disableRetryOnRateLimit: true,
    fetch: ((input: Parameters<typeof fetch>[0], init?: RequestInit) =>
      fetchFn(input, { ...init, redirect: "error", signal: AbortSignal.timeout(RPC_TIMEOUT_MS) })) as typeof fetch,
  });
}

export function programDataAddress(programId: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([programId.toBuffer()], new PublicKey(UPGRADEABLE_LOADER_ID))[0];
}

async function callNetwork<T>(rpcUrl: string, what: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err: unknown) {
    const isLocal = LOOPBACK_HOSTS.has(new URL(rpcUrl).hostname);
    const advice = isLocal
      ? "Start your local network in a terminal with: solana-test-validator"
      : "Check your internet connection, or try again later.";
    const detail = redactString(err instanceof Error ? err.message : String(err)).slice(0, 200);
    throw new ProviderError(`Could not ${what}: the Solana network did not answer (${detail}). ${advice}`, true, err);
  }
}

/** ProgramData layout: u32 tag (3), u64 slot, Option<Pubkey> upgrade authority. */
export function parseProgramData(data: Uint8Array): ProgramState | undefined {
  if (data.length < 13 || new DataView(data.buffer, data.byteOffset).getUint32(0, true) !== 3) return undefined;
  if (data[12] === 0) return { upgradeAuthority: null };
  if (data.length < 45) return undefined;
  return { upgradeAuthority: new PublicKey(data.subarray(13, 45)).toBase58() };
}

export function createChain(rpcUrl: string, fetchFn?: typeof fetch): Chain {
  const connection = createConnection(rpcUrl, fetchFn);
  return {
    genesisHash: () => callNetwork(rpcUrl, "check the network", () => connection.getGenesisHash()),
    balanceLamports: (address) => callNetwork(rpcUrl, "read the wallet balance", () => connection.getBalance(new PublicKey(address))),
    rentLamports: (bytes) => callNetwork(rpcUrl, "read the storage price", () => connection.getMinimumBalanceForRentExemption(bytes)),
    programState: (programId) =>
      callNetwork(rpcUrl, "look up the program", async () => {
        const info = await connection.getAccountInfo(programDataAddress(new PublicKey(programId)));
        return info ? parseProgramData(info.data) : undefined;
      }),
  };
}
