import type { APIRequestContext } from "@playwright/test";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { formatSiwsMessage, type SiwsMessageData } from "../../lib/siws/format";
import { APP_URL } from "./env";

/**
 * ARRANGE helpers (Agent.md 18.2): talk to the real Auth.js endpoints (nonce -> SIWS message signed
 * with a real ed25519 key -> csrf -> /api/auth/callback/solana). The sign-in UI itself is tested by
 * clicking (auth-ui.spec.ts); server-side verification rules are tested here against the real test DB.
 */

export function keypair(seedByte: number) {
  return nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(seedByte));
}

export async function fetchNonce(request: APIRequestContext): Promise<{ nonce: string; expiresAt: string }> {
  const res = await request.get("/api/auth/nonce");
  if (!res.ok()) throw new Error(`nonce failed: HTTP ${res.status()}`);
  return (await res.json()) as { nonce: string; expiresAt: string };
}

export async function buildSigned(
  request: APIRequestContext,
  seedByte: number,
  overrides: Partial<SiwsMessageData> = {},
  signWithSeedByte = seedByte,
): Promise<{ address: string; message: string; signature: string; nonce: string }> {
  const kp = keypair(seedByte);
  const address = bs58.encode(kp.publicKey);
  const { nonce, expiresAt } = overrides.nonce ? { nonce: overrides.nonce, expiresAt: overrides.expirationTime ?? "" } : await fetchNonce(request);
  const url = new URL(APP_URL);
  const message = formatSiwsMessage({
    domain: url.host,
    address,
    statement: "Sign in to SolanaPilot Explorer with your Solana account.",
    uri: url.origin,
    version: "1",
    issuedAt: new Date().toISOString(),
    expirationTime: expiresAt || undefined,
    ...overrides,
    nonce,
  });
  const signature = bs58.encode(
    nacl.sign.detached(new TextEncoder().encode(message), keypair(signWithSeedByte).secretKey),
  );
  return { address, message, signature, nonce };
}

/** Posts to the real credentials callback; returns whether a session now exists in this context. */
export async function postSolanaCallback(
  request: APIRequestContext,
  message: string,
  signature: string,
  headers: Record<string, string> = {},
): Promise<boolean> {
  const csrfRes = await request.get("/api/auth/csrf");
  const { csrfToken } = (await csrfRes.json()) as { csrfToken: string };
  await request.post("/api/auth/callback/solana", {
    form: { message, signature, csrfToken, callbackUrl: "/" },
    maxRedirects: 0,
    headers,
  });
  const session = (await (await request.get("/api/auth/session")).json()) as { user?: { id?: string } } | null;
  return Boolean(session?.user?.id);
}

export async function signInViaApi(request: APIRequestContext, seedByte: number): Promise<{ address: string }> {
  const signed = await buildSigned(request, seedByte);
  if (!(await postSolanaCallback(request, signed.message, signed.signature))) {
    throw new Error("signInViaApi: no session after the Solana callback");
  }
  return { address: signed.address };
}
