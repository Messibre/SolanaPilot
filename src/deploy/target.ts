/**
 * Decides the network and wallet for a run, once. The choice comes from SolanaPilot's own settings,
 * never from Anchor.toml or the CLI's configured cluster, and the network must prove what it is by
 * its genesis hash. Mainnet and testnet are always refused.
 * Boundary constraint: Zero vscode imports allowed.
 */

import * as fs from "node:fs";
import { ConfigError, ToolRefusedError } from "../core/errors";
import type { ProcessRunner } from "../exec/types";
import { redactString } from "../security/redact";
import type { Chain, Cluster, DeploySettings, DeployTarget } from "./types";

export const DEFAULT_RPC_URL: Record<Cluster, string> = {
  devnet: "https://api.devnet.solana.com",
  localnet: "http://127.0.0.1:8899",
};

/** Genesis hashes of the public networks. A hash identifies a network; a name in a URL does not. */
export const PUBLIC_GENESIS = {
  devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
  testnet: "4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY",
  mainnet: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
} as const;

export const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** Throws ToolRefusedError unless `genesis` is the hash the chosen cluster must have. */
export function assertGenesis(cluster: Cluster, genesis: string): void {
  if (genesis === PUBLIC_GENESIS.mainnet) {
    throw new ToolRefusedError("This address is Solana mainnet, where mistakes cost real money. SolanaPilot never uses mainnet.");
  }
  if (cluster === "devnet" && genesis !== PUBLIC_GENESIS.devnet) {
    throw new ToolRefusedError("This address is not Solana devnet. Nothing was sent. Check the setting solanaPilot.deploy.rpcUrl.");
  }
  const isPublic = (Object.values(PUBLIC_GENESIS) as string[]).includes(genesis);
  if (cluster === "localnet" && isPublic) {
    throw new ToolRefusedError("This address is a public network, not a local validator. Nothing was sent.");
  }
}

/** Checks the form of the RPC address: https for devnet, this computer only for localnet. */
export function parseRpcUrl(settings: Pick<DeploySettings, "cluster" | "rpcUrl">): string {
  const raw = settings.rpcUrl.trim() || DEFAULT_RPC_URL[settings.cluster];
  let url: URL;
  try {
    url = new URL(raw);
  } catch (err: unknown) {
    throw new ConfigError("The setting solanaPilot.deploy.rpcUrl is not a valid address.", err);
  }
  if (url.username || url.password) {
    throw new ConfigError("The RPC address must not contain a user name or password.");
  }
  if (settings.cluster === "localnet" && !LOOPBACK_HOSTS.has(url.hostname)) {
    throw new ToolRefusedError("A local validator must run on this computer (127.0.0.1 or localhost).");
  }
  if (settings.cluster === "devnet" && url.protocol !== "https:") {
    throw new ToolRefusedError("The devnet RPC address must start with https://.");
  }
  return url.href;
}

/** For files that browsers read. Your own devnet address can contain a key, so it stays out of them. */
export function publicRpcUrl(settings: DeploySettings): string {
  return settings.cluster === "localnet" ? parseRpcUrl(settings) : DEFAULT_RPC_URL.devnet;
}

async function findWalletPath(runner: ProcessRunner, cwd: string, signal?: AbortSignal): Promise<string> {
  const res = await runner("solana", ["config", "get"], { cwd, signal, timeoutMs: 15_000 });
  const match = /^Keypair Path:\s*(.+?)\s*$/m.exec(res.stdout);
  if (res.exitCode !== 0 || !match) {
    throw new ConfigError("No Solana wallet found. Create one with 'solana-keygen new', or set solanaPilot.deploy.walletPath.");
  }
  return match[1];
}

/** Looks for the wallet file without reading it. Hardware wallets are not files, so they count as found. */
export async function hasWallet(settings: DeploySettings, runner: ProcessRunner, cwd: string): Promise<boolean> {
  const walletPath = settings.walletPath.trim() || (await findWalletPath(runner, cwd));
  return /^[a-z]+:\/\//i.test(walletPath) || fs.existsSync(walletPath);
}

export interface ResolveTargetInput {
  settings: DeploySettings;
  runner: ProcessRunner;
  createChain: (rpcUrl: string) => Chain;
  cwd: string;
  signal?: AbortSignal;
}

/** Resolves and verifies the deploy target. Reads the wallet's public address only. */
export async function resolveDeployTarget(input: ResolveTargetInput): Promise<DeployTarget> {
  const { settings, runner, cwd, signal } = input;
  const rpcUrl = parseRpcUrl(settings);
  assertGenesis(settings.cluster, await input.createChain(rpcUrl).genesisHash());

  const walletPath = settings.walletPath.trim() || (await findWalletPath(runner, cwd, signal));
  const res = await runner("solana", ["address", "-k", walletPath], { cwd, signal, timeoutMs: 60_000 });
  const walletAddress = res.stdout.trim();
  if (res.exitCode !== 0 || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(walletAddress)) {
    throw new ConfigError(
      `The wallet file could not be opened: ${redactString(res.stderr.trim()).slice(0, 200)}. Create one with 'solana-keygen new', or set solanaPilot.deploy.walletPath.`
    );
  }
  return { cluster: settings.cluster, rpcUrl, walletPath, walletAddress };
}
