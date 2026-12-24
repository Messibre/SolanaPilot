import "server-only";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { formatSiwsMessage, parseSiwsMessage, type SiwsMessageData } from "./format";
import { defaultNonceStore, type NonceStore } from "./nonce-store";

export interface VerifySiwsParams {
  message: string;
  signature: string;
  expectedDomain: string;
  expectedUri: string;
  /** What the person agreed to: sign in, or link to one account. */
  expectedStatement?: string;
  /** The nonce this browser asked for. A message signed for another browser is refused. */
  expectedNonce?: string;
  nonceStore?: NonceStore;
  now?: Date;
}

export type VerifySiwsResult =
  | { ok: true; data: SiwsMessageData }
  | { ok: false; error: string };

/** Longest valid values: a base58 key of 32 bytes and a signature of 64 bytes. Decoding is quadratic. */
const MAX_MESSAGE_LENGTH = 1000;
const MAX_ADDRESS_LENGTH = 44;
const MAX_SIGNATURE_LENGTH = 88;

/**
 * Public keys of small order (sign bit cleared). Anyone can make a signature that verifies for them,
 * for example for the System Program address, so they never prove who somebody is.
 */
const SMALL_ORDER_KEYS = new Set([
  "0000000000000000000000000000000000000000000000000000000000000000",
  "0100000000000000000000000000000000000000000000000000000000000000",
  "26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05",
  "c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a",
  "ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f",
  "edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f",
  "eeffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f",
]);

function isSmallOrder(key: Uint8Array): boolean {
  const bytes = Buffer.from(key);
  bytes[31] &= 0x7f;
  return SMALL_ORDER_KEYS.has(bytes.toString("hex"));
}

/**
 * Verifies a SIWS message, its ed25519 signature, domain/URI constraints,
 * and atomically consumes the single-use nonce.
 */
export async function verifySiwsMessage(
  params: VerifySiwsParams
): Promise<VerifySiwsResult> {
  const now = params.now ?? new Date();
  const store = params.nonceStore ?? defaultNonceStore;

  const parsed = params.message.length <= MAX_MESSAGE_LENGTH ? parseSiwsMessage(params.message) : null;
  // Only the exact text this site builds is accepted: no extra, repeated or reordered lines.
  if (!parsed || formatSiwsMessage(parsed) !== params.message) {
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

  if (params.expectedStatement !== undefined && parsed.statement !== params.expectedStatement) {
    return { ok: false, error: "This signature was made for something else" };
  }
  if ("expectedNonce" in params && parsed.nonce !== params.expectedNonce) {
    return { ok: false, error: "This signature was requested by another browser" };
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
  if (parsed.address.length > MAX_ADDRESS_LENGTH) return { ok: false, error: "Malformed base58 address" };
  if (params.signature.length > MAX_SIGNATURE_LENGTH) return { ok: false, error: "Malformed base58 signature" };

  try {
    pubkeyBytes = bs58.decode(parsed.address);
    if (pubkeyBytes.length !== 32) {
      return { ok: false, error: "Invalid base58 public key length (must be 32 bytes)" };
    }
  } catch {
    return { ok: false, error: "Malformed base58 address" };
  }
  if (isSmallOrder(pubkeyBytes)) {
    return { ok: false, error: "This address cannot be used to sign in" };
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
