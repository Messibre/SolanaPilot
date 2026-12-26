/** A local Solana network with the real registry program, and a throwaway wallet. */
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net, { type AddressInfo } from "node:net";
import path from "node:path";
import { Connection, Keypair, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { killTree } from "../../src/exec/processRunner";
import { REGISTRY_PROGRAM_ID } from "../../src/registry/client";

export const ROOT = path.resolve(__dirname, "..", "..");
export const REGISTRY_SO = path.join(ROOT, "target", "deploy", "solanapilot_registry.so");

export async function freePort(): Promise<number> {
  const server = net.createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

export async function waitFor(what: string, seconds: number, check: () => Promise<boolean>): Promise<void> {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    if (await check().catch(() => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`${what} was not ready after ${seconds} s`);
}

export interface Wallet {
  keypair: Keypair;
  path: string;
  address: string;
}

export function createWallet(folder: string, name: string): Wallet {
  const keypair = Keypair.generate();
  const file = path.join(folder, `${name}.json`);
  fs.writeFileSync(file, JSON.stringify([...keypair.secretKey]), { mode: 0o600 });
  return { keypair, path: file, address: keypair.publicKey.toBase58() };
}

export interface Network {
  rpcUrl: string;
  connection: Connection;
  fund(wallet: Wallet, sol: number): Promise<void>;
  stop(): void;
}

export async function startNetwork(folder: string): Promise<Network> {
  const base = 21_000 + Math.floor(Math.random() * 20_000);
  const authority = Keypair.generate().publicKey.toBase58();
  const args = [
    "--quiet", "--reset", "--ledger", path.join(folder, "ledger"),
    "--rpc-port", String(base), "--faucet-port", String(base + 2), "--gossip-port", String(base + 3),
    "--dynamic-port-range", `${base + 10}-${base + 45}`,
    "--upgradeable-program", REGISTRY_PROGRAM_ID.toBase58(), REGISTRY_SO, authority,
  ];
  const child: ChildProcess = spawn("solana-test-validator", args, { stdio: "ignore", detached: true });
  const rpcUrl = `http://127.0.0.1:${base}`;
  const connection = new Connection(rpcUrl, "confirmed");
  await waitFor("The local network", 90, async () => (await connection.getSlot()) > 0);
  return {
    rpcUrl,
    connection,
    async fund(wallet, sol) {
      const signature = await connection.requestAirdrop(wallet.keypair.publicKey, sol * LAMPORTS_PER_SOL);
      await connection.confirmTransaction({ signature, ...(await connection.getLatestBlockhash()) });
    },
    stop: () => killTree(child),
  };
}
