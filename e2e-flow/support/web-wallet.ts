/** A browser wallet for the throwaway key, with the same interface as Phantom. Its signatures are real. */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { Keypair } from "@solana/web3.js";
import { ROOT } from "./network";

export async function installWallet(page: Page, secretKey: Uint8Array): Promise<void> {
  await page.addInitScript(readFileSync(path.join(ROOT, "web-explorer", "node_modules", "tweetnacl", "nacl-fast.min.js"), "utf8"));
  const address = Keypair.fromSecretKey(secretKey).publicKey.toBase58();
  await page.addInitScript(
    ({ secret, address: text }) => {
      const page = window as unknown as { nacl: { sign: { detached(m: Uint8Array, k: Uint8Array): Uint8Array } }; phantom: unknown; solana: unknown };
      const publicKey = { toBase58: () => text, toString: () => text };
      const wallet = {
        isPhantom: true,
        publicKey,
        isConnected: true,
        connect: async () => ({ publicKey }),
        disconnect: async () => undefined,
        signMessage: async (message: Uint8Array) => ({ signature: page.nacl.sign.detached(message, Uint8Array.from(secret)), publicKey }),
        on: () => undefined,
        off: () => undefined,
        removeListener: () => undefined,
      };
      page.phantom = { solana: wallet };
      page.solana = wallet;
    },
    { secret: [...secretKey], address },
  );
}
