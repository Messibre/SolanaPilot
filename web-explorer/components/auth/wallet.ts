"use client";

import bs58 from "bs58";
import { formatSiwsMessage } from "@/lib/siws/format";

export type WalletKey = "phantom" | "solflare" | "backpack";

export interface WalletOption {
  key: WalletKey;
  name: string;
  installed: boolean;
}

interface InjectedSolanaProvider {
  connect: () => Promise<{ publicKey: { toBase58: () => string } }>;
  signMessage: (message: Uint8Array, encoding?: string) => Promise<{ signature: Uint8Array }>;
}

type InjectedWindow = {
  phantom?: { solana?: InjectedSolanaProvider };
  solflare?: InjectedSolanaProvider;
  backpack?: InjectedSolanaProvider;
  solana?: InjectedSolanaProvider;
};

function provider(key: WalletKey): InjectedSolanaProvider | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as InjectedWindow;
  if (key === "phantom") return w.phantom?.solana ?? w.solana ?? null;
  if (key === "solflare") return w.solflare ?? null;
  return w.backpack ?? null;
}

export function detectWallets(): WalletOption[] {
  return [
    { key: "phantom", name: "Phantom", installed: provider("phantom") !== null },
    { key: "solflare", name: "Solflare", installed: provider("solflare") !== null },
    { key: "backpack", name: "Backpack", installed: provider("backpack") !== null },
  ];
}

/** Failure with a message that is safe and useful to show to the user. */
export class WalletFlowError extends Error {
  constructor(
    readonly reason: "not_installed" | "rejected" | "rate_limited" | "unavailable" | "failed",
    message: string,
  ) {
    super(message);
    this.name = "WalletFlowError";
  }
}

export interface SignedSiws {
  address: string;
  message: string;
  signature: string;
}

/**
 * Connect the wallet, fetch a single-use nonce, build the SIWS message for THIS site and have the
 * wallet sign it. The caller decides what to do with the signature (sign in, or link to an account).
 */
export async function requestWalletSignature(
  key: WalletKey,
  onStep?: (step: "connecting" | "signing") => void,
): Promise<SignedSiws> {
  const wallet = provider(key);
  if (!wallet) {
    throw new WalletFlowError("not_installed", "That wallet is not installed in this browser.");
  }

  onStep?.("connecting");
  let address: string;
  try {
    address = (await wallet.connect()).publicKey.toBase58();
  } catch {
    throw new WalletFlowError("rejected", "The wallet connection was cancelled.");
  }

  const nonceRes = await fetch("/api/auth/nonce", { cache: "no-store" });
  if (nonceRes.status === 429) {
    throw new WalletFlowError("rate_limited", "Too many sign-in attempts. Please wait a minute and try again.");
  }
  if (!nonceRes.ok) {
    throw new WalletFlowError("unavailable", "Sign-in is temporarily unavailable. Please try again later.");
  }
  const { nonce, expiresAt } = (await nonceRes.json()) as { nonce: string; expiresAt: string };

  const message = formatSiwsMessage({
    domain: window.location.host,
    address,
    statement: "Sign in to SolanaPilot Explorer with your Solana account.",
    uri: window.location.origin,
    version: "1",
    nonce,
    issuedAt: new Date().toISOString(),
    expirationTime: expiresAt,
  });

  onStep?.("signing");
  let signature: Uint8Array;
  try {
    signature = (await wallet.signMessage(new TextEncoder().encode(message), "utf8")).signature;
  } catch {
    throw new WalletFlowError("rejected", "The signature request was cancelled.");
  }

  return { address, message, signature: bs58.encode(signature) };
}

export function shortAddress(address: string): string {
  return address.length > 12 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}
