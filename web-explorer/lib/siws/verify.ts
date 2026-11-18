import "server-only";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { parseSiwsMessage, type SiwsMessageData } from "./format";
import { defaultNonceStore, type NonceStore } from "./nonce-store";

export interface VerifySiwsParams {
  message: string;
  signature: string;
  expectedDomain: string;
  expectedUri: string;
  nonceStore?: NonceStore;
  now?: Date;
}

export type VerifySiwsResult =
  | { ok: true; data: SiwsMessageData }
  | { ok: false; error: string };

/**
 * Verifies a SIWS message, its ed25519 signature, domain/URI constraints,
 * and atomically consumes the single-use nonce.
 */
export async function verifySiwsMessage(
  params: VerifySiwsParams
): Promise<VerifySiwsResult> {
  const now = params.now ?? new Date();
  const store = params.nonceStore ?? defaultNonceStore;

  const parsed = parseSiwsMessage(params.message);
  if (!parsed) {
    return { ok: false, error: "Invalid SIWS message format" };
  }

  // 1. Domain verification
  if (parsed.domain !== params.expectedDomain) {
    return { ok: false, error: `SIWS domain mismatch: expected ${params.expectedDomain}, got ${parsed.domain}` };
  }

  // 2. URI verification
  if (parsed.uri !== params.expectedUri) {
    return { ok: false, error: `SIWS URI mismatch: expected ${params.expectedUri}, got ${parsed.uri}` };
  }

  // 3. Expiration verification
  if (parsed.expirationTime) {
    const expDate = new Date(parsed.expirationTime);
    if (isNaN(expDate.getTime()) || expDate.getTime() <= now.getTime()) {
      return { ok: false, error: "SIWS message has expired" };
    }
  }

  // 4. Decode and validate Base58 Public Key and Signature
  let pubkeyBytes: Uint8Array;
  let signatureBytes: Uint8Array;

  try {
    pubkeyBytes = bs58.decode(parsed.address);
    if (pubkeyBytes.length !== 32) {
      return { ok: false, error: "Invalid base58 public key length (must be 32 bytes)" };
    }
  } catch {
    return { ok: false, error: "Malformed base58 address" };
  }

  try {
    signatureBytes = bs58.decode(params.signature);
    if (signatureBytes.length !== 64) {
      return { ok: false, error: "Invalid base58 signature length (must be 64 bytes)" };
    }
  } catch {
    return { ok: false, error: "Malformed base58 signature" };
  }

  // 5. Verify cryptographic ed25519 signature
  const messageBytes = new TextEncoder().encode(params.message);
  const isValidSig = nacl.sign.detached.verify(messageBytes, signatureBytes, pubkeyBytes);
  if (!isValidSig) {
    return { ok: false, error: "Invalid signature for SIWS message" };
  }

  // 6. Atomically consume the single-use nonce
  const nonceStatus = await store.consumeNonce(parsed.nonce, now);
  if (nonceStatus === "already_used") {
    return { ok: false, error: "Nonce has already been used (replayed nonce)" };
  }
  if (nonceStatus === "expired") {
    return { ok: false, error: "Nonce has expired" };
  }
  if (nonceStatus === "not_found") {
    return { ok: false, error: "Nonce not found or invalid" };
  }

  return { ok: true, data: parsed };
}
