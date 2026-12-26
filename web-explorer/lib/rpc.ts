import "server-only";
import { Connection } from "@solana/web3.js";

const DEFAULT_RPC_URL = "https://api.devnet.solana.com";
const RPC_TIMEOUT_MS = 10_000;

let connection: Connection | undefined;

/** The one connection of this server to the network. The browser never calls the RPC. */
export function rpcConnection(): Connection {
  connection ??= new Connection(process.env.SOLANA_RPC_URL || DEFAULT_RPC_URL, {
    commitment: "confirmed",
    disableRetryOnRateLimit: true,
    fetch: (url, init) => fetch(url as string, { ...(init as RequestInit), signal: AbortSignal.timeout(RPC_TIMEOUT_MS) }) as never,
  });
  return connection;
}

/** How long a read is reused: 30 s for each server, REGISTRY_CACHE_TTL_MS overrides it. */
export function cacheTtlMs(): number {
  const raw = process.env.REGISTRY_CACHE_TTL_MS;
  const ms = Number(raw);
  return raw && Number.isFinite(ms) && ms >= 0 ? ms : 30_000;
}
