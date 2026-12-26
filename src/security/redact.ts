/**
 * Deep redaction utility for logs, errors, and receipts.
 * Strictly adheres to Agent.md §10 and §14.
 * Zero vscode imports allowed.
 */

import { createPrivateKey, createPublicKey } from "node:crypto";

const GEMINI_REGEX = /AIza[0-9A-Za-z_-]{35}|\bAQ\.[0-9A-Za-z_-]{20,}/g;
const ANTHROPIC_REGEX = /sk-ant-[a-zA-Z0-9_-]{20,}/g;
const OPENAI_REGEX = /sk-[a-zA-Z0-9_-]{20,}/g;
const GITHUB_REGEX = /\bgh[pousr]_[a-zA-Z0-9]{36,}|\bgithub_pat_[a-zA-Z0-9_]{20,}/g;
const JWT_REGEX = /\beyJ[a-zA-Z0-9_-]{8,}\.eyJ[a-zA-Z0-9_-]{8,}\.[a-zA-Z0-9_-]+/g;
const BEARER_REGEX = /Bearer\s+[a-zA-Z0-9_.\-~+/=]{20,}/gi;
const PRIVATE_KEY_REGEX = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----|-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g;
const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const URL_CREDS_REGEX = /(https?:\/\/)([^:\s/]+):([^@\s/]+)@/g;
/** RPC providers put the key in the address: ?api-key=... */
const URL_KEY_REGEX = /([?&](?:api[-_]?key|key|token|access[-_]?token|secret)=)[^&\s"'<>]+/gi;
/** A Solana keypair file: 64 numbers in square brackets. */
const KEYPAIR_BYTES_REGEX = /\[\s*(?:\d{1,3}\s*,\s*){63}\d{1,3}\s*,?\s*\]/g;

// 64 bytes in base58 are 80 to 90 characters. Both a Solana secret key and a transaction signature
// look like this; isTransactionSignature tells them apart. Public keys are 32 to 44 characters.
const BASE58_64_BYTES_REGEX = /\b[1-9A-HJ-NP-Za-km-z]{80,90}\b/g;
const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

const SENSITIVE_KEY_REGEX =
  /^(key|token|auth|bearer)$|(api[_-]?key|secret|secret[_-]?key|password|passwd|authorization|private[_-]?key|(access|refresh|id|session)[_-]?token|mnemonic|seed|seed[_-]?phrase)$/i;

function decodeBase58(text: string): Buffer {
  let value = 0n;
  for (const char of text) value = value * 58n + BigInt(BASE58_ALPHABET.indexOf(char));
  const hex = value.toString(16);
  const body = Buffer.from(hex.padStart(hex.length + (hex.length % 2), "0"), "hex");
  const leadingZeros = /^1*/.exec(text)?.[0].length ?? 0;
  return Buffer.concat([Buffer.alloc(leadingZeros), body]);
}

/**
 * A secret key ends with the public key that belongs to its first half; a transaction signature
 * does not. Anything of another length is treated as a secret, to be safe.
 */
function isTransactionSignature(text: string): boolean {
  const bytes = decodeBase58(text);
  if (bytes.length !== 64) return false;
  const der = Buffer.concat([ED25519_PKCS8_PREFIX, bytes.subarray(0, 32)]);
  const privateKey = createPrivateKey({ key: der, format: "der", type: "pkcs8" });
  const publicKey = createPublicKey(privateKey).export({ format: "der", type: "spki" });
  return !publicKey.subarray(-32).equals(bytes.subarray(32));
}

/**
 * Redact sensitive patterns from a single string.
 */
export function redactString(str: string): string {
  if (!str) return str;
  return str
    .replace(URL_CREDS_REGEX, "$1[redacted:credentials]@")
    .replace(URL_KEY_REGEX, "$1[redacted:url_key]")
    .replace(PRIVATE_KEY_REGEX, "[redacted:private_key]")
    .replace(KEYPAIR_BYTES_REGEX, "[redacted:solana_keypair_bytes]")
    .replace(GEMINI_REGEX, (m) => `${m.slice(0, m.startsWith("AQ.") ? 3 : 4)}...[redacted:gemini]`)
    .replace(ANTHROPIC_REGEX, "sk-ant...[redacted:anthropic]")
    .replace(OPENAI_REGEX, "sk...[redacted:openai]")
    .replace(GITHUB_REGEX, (m) => `${m.slice(0, 3)}...[redacted:github]`)
    .replace(JWT_REGEX, "[redacted:jwt]")
    .replace(BEARER_REGEX, "Bearer [redacted:token]")
    .replace(BASE58_64_BYTES_REGEX, (m) => (isTransactionSignature(m) ? m : "[redacted:base58_secret]"))
    .replace(EMAIL_REGEX, "[redacted:email]");
}

/**
 * Check if an array is a 64-byte Solana secret keypair.
 */
function is64ByteKeypairArray(arr: unknown[]): boolean {
  if (arr.length !== 64) return false;
  return arr.every((item) => typeof item === "number" && Number.isInteger(item) && item >= 0 && item <= 255);
}

/**
 * Recursively deep-redacts any value, preserving shape while preventing secret leakage.
 * Handles cyclic references safely using a WeakSet.
 */
export function redact(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === "string") {
    return redactString(value);
  }

  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint" || typeof value === "symbol") {
    return value;
  }

  if (typeof value === "function") {
    return "[Function]";
  }

  if (typeof value === "object") {
    if (seen.has(value)) {
      return "[Circular]";
    }
    seen.add(value);

    if (value instanceof Date) {
      return new Date(value.getTime());
    }

    if (value instanceof RegExp) {
      return value;
    }

    if (value instanceof Error) {
      const copy = new (value.constructor as new (msg?: string) => Error)(redactString(value.message));
      copy.name = value.name;
      if (value.stack) {
        copy.stack = redactString(value.stack);
      }
      return copy;
    }

    if (Array.isArray(value)) {
      if (is64ByteKeypairArray(value)) {
        return "[redacted:solana_keypair_bytes]";
      }
      return value.map((item) => redact(item, seen));
    }

    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_REGEX.test(k) && (typeof v !== "object" || v === null)) {
        result[k] = "[redacted:sensitive_key]";
      } else {
        result[k] = redact(v, seen);
      }
    }
    return result;
  }

  return value;
}
