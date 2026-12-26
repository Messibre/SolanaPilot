/**
 * Opens the wallet file to sign a registry transaction. This is the only place where SolanaPilot reads
 * a secret key itself; deploys are signed by the Solana CLI. The key stays in memory, and no error
 * message contains any part of the file.
 * Boundary constraint: Zero vscode imports allowed.
 */

import * as fs from "node:fs";
import { Keypair } from "@solana/web3.js";
import { z } from "zod";
import { ConfigError } from "../core/errors";
import type { DeployTarget } from "../deploy/types";

const secretKeySchema = z.array(z.number().int().min(0).max(255)).length(64);

export function openWallet(target: Pick<DeployTarget, "walletPath" | "walletAddress">): Keypair {
  if (/^(usb:|prompt:|stdin:|-$|ask$)/i.test(target.walletPath)) {
    throw new ConfigError("Hardware wallets can deploy, but not register yet. Your program is deployed and works without the registry.");
  }
  const wallet = readKeypair(target.walletPath);
  if (wallet?.publicKey.toBase58() !== target.walletAddress) {
    throw new ConfigError("The wallet file could not be used to sign. Check solanaPilot.deploy.walletPath.");
  }
  return wallet;
}

function readKeypair(file: string): Keypair | undefined {
  try {
    return Keypair.fromSecretKey(Uint8Array.from(secretKeySchema.parse(JSON.parse(fs.readFileSync(file, "utf8")))));
  } catch {
    // The original error can quote the file, so it is dropped on purpose.
    return undefined;
  }
}
