import "server-only";
import { cookies } from "next/headers";
import { siwsExpectations } from "@/lib/env";
import { NONCE_COOKIE } from "./nonce-handler";
import { defaultNonceStore } from "./nonce-store";
import { verifySiwsMessage, type VerifySiwsResult } from "./verify";

/** Checks a signature the current browser sent, for exactly this statement. Uses up the nonce. */
export async function verifyBrowserSignature(
  message: string,
  signature: string,
  expectedStatement: string,
): Promise<VerifySiwsResult> {
  // Domain and URI come from AUTH_URL, never from request headers (F-08).
  const site = siwsExpectations();
  return verifySiwsMessage({
    message,
    signature,
    expectedDomain: site.domain,
    expectedUri: site.uri,
    expectedStatement,
    expectedNonce: (await cookies()).get(NONCE_COOKIE)?.value ?? "",
    nonceStore: defaultNonceStore,
  });
}
