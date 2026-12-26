"use client";

import { signIn, useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { detectWallets, requestWalletSignature, type WalletOption } from "@/components/auth/wallet";
import { shortAddress } from "@/lib/format";
import { linkStatement } from "@/lib/siws/format";

export interface ProfileIdentity {
  id: string;
  provider: string;
  providerAccountId: string;
}

export function describe(identity: ProfileIdentity): string {
  return identity.provider === "solana" ? shortAddress(identity.providerAccountId) : `GitHub #${identity.providerAccountId}`;
}

async function post(path: string, body: Record<string, string> | undefined, fallback: string): Promise<{ signedOut?: boolean }> {
  const res = await fetch(path, {
    method: "POST",
    ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const answer = (await res.json().catch(() => ({}))) as { error?: unknown; signedOut?: boolean };
  if (!res.ok) throw new Error(typeof answer.error === "string" ? answer.error : fallback);
  return answer;
}

/** Runs one action at a time. `busy` names it, `notice` and `error` say how it ended. */
function useAction(firstError: string | null) {
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState(firstError);

  async function run(name: string, fallback: string, action: () => Promise<string | null>) {
    setError(null);
    setNotice(null);
    setBusy(name);
    try {
      setNotice(await action());
    } catch (err) {
      setError(err instanceof Error ? err.message : fallback);
    } finally {
      setBusy(null);
    }
  }

  return { busy, notice, error, run };
}

/** The linked sign-in methods and the actions on them. */
export function useIdentities(initial: ProfileIdentity[], linkError: string | null) {
  const router = useRouter();
  const { data: session, update } = useSession();
  const [identities, setIdentities] = useState(initial);
  const [wallets, setWallets] = useState<WalletOption[]>([]);
  const { busy, notice, error, run } = useAction(
    linkError === "github_in_use" ? "That GitHub account is already linked to another SolanaPilot account." : null,
  );

  useEffect(() => setWallets(detectWallets()), []);

  async function reload() {
    const res = await fetch("/api/account/identities", { cache: "no-store" });
    if (res.ok) setIdentities(((await res.json()) as { identities: ProfileIdentity[] }).identities);
    await update(); // refresh the provider list carried in the session (loaded on explicit update only)
    router.refresh(); // server-rendered program list depends on linked wallets
  }

  const linkWallet = (wallet: WalletOption) =>
    run(`wallet:${wallet.key}`, "Linking failed.", async () => {
      const signed = await requestWalletSignature(wallet.key, linkStatement(session?.user?.id ?? ""));
      await post("/api/account/link", { provider: "solana", message: signed.message, signature: signed.signature }, "Linking failed.");
      await reload();
      return `Linked wallet ${shortAddress(signed.address)}.`;
    });

  const linkGitHub = () =>
    run("github", "Could not start GitHub linking.", async () => {
      await post("/api/account/link/github", undefined, "Could not start GitHub linking. Please try again.");
      await signIn("github", { redirectTo: "/profile" });
      return null;
    });

  const unlink = (identity: ProfileIdentity) =>
    run(`unlink:${identity.id}`, "Unlinking failed.", async () => {
      const { provider, providerAccountId } = identity;
      const { signedOut } = await post("/api/account/unlink", { provider, providerAccountId }, "Unlinking failed.");
      if (signedOut) {
        window.location.assign("/?signed_out=unlinked");
        return null;
      }
      await reload();
      return `Unlinked ${describe(identity)}.`;
    });

  return { identities, wallets, busy, notice, error, linkWallet, linkGitHub, unlink };
}
