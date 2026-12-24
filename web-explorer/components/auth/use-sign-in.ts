"use client";

import { signIn, useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { SIGN_IN_STATEMENT } from "@/lib/siws/format";
import { requestWalletSignature, WalletFlowError, type WalletKey } from "./wallet";

export type SignInStatus = "idle" | "connecting" | "signing" | "verifying" | "redirecting";

/** The two ways to sign in, what is happening now, and what went wrong. */
export function useSignIn(onSignedIn: () => void) {
  const router = useRouter();
  const { update } = useSession();
  const [status, setStatus] = useState<SignInStatus>("idle");
  const [error, setError] = useState<string | null>(null);

  function fail(message: string) {
    setStatus("idle");
    setError(message);
  }

  async function withWallet(key: WalletKey) {
    setError(null);
    try {
      const signed = await requestWalletSignature(key, SIGN_IN_STATEMENT, (step) => setStatus(step));
      setStatus("verifying");
      const result = await signIn("solana", { message: signed.message, signature: signed.signature, redirect: false });
      // Trust the returned result, not the HTTP status (F-02).
      if (!result || result.error || !result.ok) {
        return fail(
          result?.error === "RateLimited"
            ? "Too many sign-in attempts. Please wait a minute and try again."
            : "Your wallet signature could not be verified. Please try again.",
        );
      }
      // Refresh the client session explicitly; signIn's own background refresh was seen not to land
      // under heavy load, leaving the header signed out although the session cookie was set.
      await update();
      setStatus("idle");
      onSignedIn();
      router.refresh();
    } catch (err) {
      fail(err instanceof WalletFlowError ? err.message : "Sign-in failed. Please try again.");
    }
  }

  async function withGitHub() {
    setError(null);
    setStatus("redirecting");
    try {
      await signIn("github", { redirectTo: window.location.href });
    } catch {
      fail("Could not start GitHub sign-in. Please try again.");
    }
  }

  return { status, error, withWallet, withGitHub };
}
