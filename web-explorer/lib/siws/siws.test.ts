import { describe, it, expect, beforeEach } from "vitest";
import nacl from "tweetnacl";
import bs58 from "bs58";
import {
  formatSiwsMessage,
  verifySiwsMessage,
  type SiwsMessageData,
  InMemoryNonceStore,
} from "./index";

describe("Sign-In With Solana (SIWS) - T-065", () => {
  let nonceStore: InMemoryNonceStore;
  let keypair: nacl.SignKeyPair;
  let address: string;
  const expectedDomain = "localhost:3000";
  const expectedUri = "http://localhost:3000";

  beforeEach(() => {
    nonceStore = new InMemoryNonceStore();
    keypair = nacl.sign.keyPair();
    address = bs58.encode(keypair.publicKey);
  });

  async function createValidParams(overrides?: Partial<SiwsMessageData>) {
    const { nonce } = await nonceStore.createNonce();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 5 * 60 * 1000);

    const messageData: SiwsMessageData = {
      domain: expectedDomain,
      address,
      statement: "Sign in to SolanaPilot Explorer",
      uri: expectedUri,
      version: "1",
      nonce,
      issuedAt: now.toISOString(),
      expirationTime: expiresAt.toISOString(),
      ...overrides,
    };

    const message = formatSiwsMessage(messageData);
    const messageBytes = new TextEncoder().encode(message);
    const signatureBytes = nacl.sign.detached(messageBytes, keypair.secretKey);
    const signature = bs58.encode(signatureBytes);

    return { message, signature, nonce, messageData };
  }

  it("1. valid: verifies valid message and signature", async () => {
    const { message, signature } = await createValidParams();
    const result = await verifySiwsMessage({
      message,
      signature,
      expectedDomain,
      expectedUri,
      nonceStore,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.address).toBe(address);
    }
  });

  it("2. replayed nonce: rejects reuse of already-consumed nonce", async () => {
    const { message, signature } = await createValidParams();

    // First use succeeds
    const firstResult = await verifySiwsMessage({
      message,
      signature,
      expectedDomain,
      expectedUri,
      nonceStore,
    });
    expect(firstResult.ok).toBe(true);

    // Second use of the same message and nonce fails
    const secondResult = await verifySiwsMessage({
      message,
      signature,
      expectedDomain,
      expectedUri,
      nonceStore,
    });
    expect(secondResult.ok).toBe(false);
    if (!secondResult.ok) {
      expect(secondResult.error).toMatch(/nonce.*used|nonce.*invalid/i);
    }
  });

  it("3. expired: rejects message when expirationTime has passed", async () => {
    const past = new Date(Date.now() - 10000).toISOString();
    const { message, signature } = await createValidParams({
      expirationTime: past,
    });

    const result = await verifySiwsMessage({
      message,
      signature,
      expectedDomain,
      expectedUri,
      nonceStore,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/expired/i);
    }
  });

  it("4. wrong domain: rejects signature when domain does not match expected host", async () => {
    const { message, signature } = await createValidParams({
      domain: "attacker.com",
    });

    const result = await verifySiwsMessage({
      message,
      signature,
      expectedDomain,
      expectedUri,
      nonceStore,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/domain/i);
    }
  });

  it("5. wrong signature: rejects invalid signature", async () => {
    const { message } = await createValidParams();
    // Signature created by a different random keypair
    const otherKeypair = nacl.sign.keyPair();
    const wrongSignatureBytes = nacl.sign.detached(
      new TextEncoder().encode(message),
      otherKeypair.secretKey
    );
    const wrongSignature = bs58.encode(wrongSignatureBytes);

    const result = await verifySiwsMessage({
      message,
      signature: wrongSignature,
      expectedDomain,
      expectedUri,
      nonceStore,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/signature/i);
    }
  });

  it("6. malformed base58: rejects invalid base58 in address or signature", async () => {
    const { message } = await createValidParams();

    const badSigResult = await verifySiwsMessage({
      message,
      signature: "00OIlL-bad-base58-chars!!!",
      expectedDomain,
      expectedUri,
      nonceStore,
    });

    expect(badSigResult.ok).toBe(false);
    if (!badSigResult.ok) {
      expect(badSigResult.error).toMatch(/base58|signature/i);
    }
  });

  it("7. tampered message: rejects if message text is altered after signing", async () => {
    const { message, signature } = await createValidParams();
    // Tamper with address in message body
    const otherKeypair = nacl.sign.keyPair();
    const otherAddress = bs58.encode(otherKeypair.publicKey);
    const tamperedMessage = message.replace(address, otherAddress);

    const result = await verifySiwsMessage({
      message: tamperedMessage,
      signature,
      expectedDomain,
      expectedUri,
      nonceStore,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/signature|mismatch/i);
    }
  });

  it("8. concurrent double-use: exactly one succeeds when used concurrently", async () => {
    const { message, signature } = await createValidParams();

    const [res1, res2] = await Promise.all([
      verifySiwsMessage({
        message,
        signature,
        expectedDomain,
        expectedUri,
        nonceStore,
      }),
      verifySiwsMessage({
        message,
        signature,
        expectedDomain,
        expectedUri,
        nonceStore,
      }),
    ]);

    const successes = [res1, res2].filter((r) => r.ok);
    const failures = [res1, res2].filter((r) => !r.ok);

    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
  });

  it("9. a signature counts only for the statement and the browser it was made for", async () => {
    const check = async (extra: { expectedStatement?: string; expectedNonce?: string }) => {
      const { message, signature } = await createValidParams();
      return verifySiwsMessage({ message, signature, expectedDomain, expectedUri, nonceStore, ...extra });
    };
    expect(await check({ expectedStatement: "Sign in to SolanaPilot Explorer" })).toMatchObject({ ok: true });
    expect(await check({ expectedStatement: "Link this wallet to account usr_1." })).toMatchObject({ ok: false });
    expect(await check({ expectedNonce: "another-browser" })).toMatchObject({ ok: false });
    expect(await check({ expectedNonce: "" })).toMatchObject({ ok: false });
  });

  it("10. accepts only the exact text this site builds", async () => {
    const { nonce, messageData } = await createValidParams();
    const signed = (message: string) => ({
      message,
      signature: bs58.encode(nacl.sign.detached(new TextEncoder().encode(message), keypair.secretKey)),
    });
    const text = formatSiwsMessage(messageData);
    for (const odd of [`${text}\nURI: ${expectedUri}`, text.replace("\n\n", "\nhello\n\n"), `${text}\n`, ` ${text}`]) {
      const result = await verifySiwsMessage({ ...signed(odd), expectedDomain, expectedUri, nonceStore });
      expect(result.ok).toBe(false);
    }
    expect(await nonceStore.consumeNonce(nonce)).toBe("ok");
  });

  it("11. refuses a forged signature for the System Program address", async () => {
    address = "11111111111111111111111111111111";
    // R and the key both have small order and S is 0: about one in four messages then verifies.
    const forged = new Uint8Array(64);
    forged[0] = 1;
    let accepted = 0;
    for (let i = 0; i < 40; i++) {
      const { message } = await createValidParams();
      const bytes = new TextEncoder().encode(message);
      if (nacl.sign.detached.verify(bytes, forged, new Uint8Array(32))) accepted += 1;
      const result = await verifySiwsMessage({ message, signature: bs58.encode(forged), expectedDomain, expectedUri, nonceStore });
      expect(result.ok).toBe(false);
    }
    expect(accepted).toBeGreaterThan(0);
  });

  it("12. answers at once for a very long address or signature", async () => {
    const { message, signature } = await createValidParams({ address: "2".repeat(900) });
    const start = Date.now();
    for (const input of [{ message, signature }, { message, signature: "2".repeat(500_000) }, { message: "x".repeat(1e6), signature }]) {
      expect((await verifySiwsMessage({ ...input, expectedDomain, expectedUri, nonceStore })).ok).toBe(false);
    }
    expect(Date.now() - start).toBeLessThan(500);
  });
});
