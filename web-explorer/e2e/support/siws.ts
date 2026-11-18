import type { APIRequestContext } from "@playwright/test";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { formatSiwsMessage } from "../../lib/siws/format";
import { APP_URL } from "./env";

/**
 * ARRANGE helper (Agent.md 18.2): creates a real session through the real Auth.js endpoints
 * (nonce -> SIWS message signed with a real ed25519 key -> csrf -> /api/auth/callback/solana).
 * Use it only to set up state for scenarios that test something else; the sign-in UI itself is
 * tested by clicking (auth-ui.spec.ts).
 */
export async function signInViaApi(request: APIRequestContext, seedByte: number): Promise<{ address: string }> {
  const kp = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(seedByte));
  const address = bs58.encode(kp.publicKey);

  const nonceRes = await request.get("/api/auth/nonce");
  if (!nonceRes.ok()) throw new Error(`nonce failed: HTTP ${nonceRes.status()}`);
  const { nonce, expiresAt } = (await nonceRes.json()) as { nonce: string; expiresAt: string };

  const url = new URL(APP_URL);
  const message = formatSiwsMessage({
    domain: url.host,
    address,
    statement: "Sign in to SolanaPilot Explorer with your Solana account.",
    uri: url.origin,
    version: "1",
    nonce,
    issuedAt: new Date().toISOString(),
    expirationTime: expiresAt,
  });
  const signature = bs58.encode(nacl.sign.detached(new TextEncoder().encode(message), kp.secretKey));

  const csrfRes = await request.get("/api/auth/csrf");
  const { csrfToken } = (await csrfRes.json()) as { csrfToken: string };

  await request.post("/api/auth/callback/solana", {
    form: { message, signature, csrfToken, callbackUrl: "/" },
    maxRedirects: 0,
  });

  const session = (await (await request.get("/api/auth/session")).json()) as { user?: { id?: string } } | null;
  if (!session?.user?.id) throw new Error("signInViaApi: no session after the Solana callback");
  return { address };
}
