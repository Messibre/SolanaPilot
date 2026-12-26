"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { signIn, useSession } from "next-auth/react";
import { Github, Loader2, Plus, ShieldCheck, Trash2, User, Wallet } from "lucide-react";
import { detectWallets, requestWalletSignature, shortAddress, WalletFlowError, type WalletOption } from "@/components/auth/wallet";
import { linkStatement } from "@/lib/siws/format";

export interface ProfileIdentity {
  id: string;
  provider: string;
  providerAccountId: string;
}

interface ProfileProgram {
  programId: string;
  programName: string;
}

interface ProfileViewProps {
  initialIdentities: ProfileIdentity[];
  /** Resolved on the server from the user's linked wallets; null = registry unavailable. */
  programs: ProfileProgram[] | null;
  linkError: string | null;
}

const BUTTON =
  "inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-surface-2 px-3 text-xs font-medium text-foreground hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50";

function describe(identity: ProfileIdentity): string {
  return identity.provider === "solana" ? shortAddress(identity.providerAccountId) : `GitHub #${identity.providerAccountId}`;
}

export function ProfileView({ initialIdentities, programs, linkError }: ProfileViewProps) {
  const router = useRouter();
  const { data: session, update } = useSession();
  const [identities, setIdentities] = useState<ProfileIdentity[]>(initialIdentities);
  const [wallets, setWallets] = useState<WalletOption[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    linkError === "github_in_use" ? "That GitHub account is already linked to another SolanaPilot account." : null,
  );
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => setWallets(detectWallets()), []);

  const hasGitHub = identities.some((i) => i.provider === "github");

  async function reload() {
    const res = await fetch("/api/account/identities", { cache: "no-store" });
    if (res.ok) setIdentities(((await res.json()) as { identities: ProfileIdentity[] }).identities);
    await update(); // refresh the provider list carried in the session (loaded on explicit update only)
    router.refresh(); // server-rendered program list depends on linked wallets
  }

  async function linkWallet(w: WalletOption) {
    setError(null);
    setNotice(null);
    setBusy(`wallet:${w.key}`);
    try {
      const signed = await requestWalletSignature(w.key, linkStatement(session?.user?.id ?? ""));
      const res = await fetch("/api/account/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "solana", message: signed.message, signature: signed.signature }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Linking failed.");
      setNotice(`Linked wallet ${shortAddress(signed.address)}.`);
      await reload();
    } catch (err) {
      setError(err instanceof WalletFlowError || err instanceof Error ? err.message : "Linking failed.");
    } finally {
      setBusy(null);
    }
  }

  async function linkGitHub() {
    setError(null);
    setBusy("github");
    try {
      const res = await fetch("/api/account/link/github", { method: "POST" });
      if (!res.ok) throw new Error("Could not start GitHub linking. Please try again.");
      await signIn("github", { redirectTo: "/profile" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start GitHub linking.");
      setBusy(null);
    }
  }

  async function unlink(identity: ProfileIdentity) {
    setError(null);
    setNotice(null);
    setBusy(`unlink:${identity.id}`);
    try {
      const res = await fetch("/api/account/unlink", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: identity.provider, providerAccountId: identity.providerAccountId }),
      });
      const body = (await res.json()) as { error?: string; signedOut?: boolean };
      if (!res.ok) throw new Error(body.error ?? "Unlinking failed.");
      if (body.signedOut) {
        window.location.assign("/?signed_out=unlinked");
        return;
      }
      setNotice(`Unlinked ${describe(identity)}.`);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unlinking failed.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <section aria-labelledby="profile-title" className="rounded-lg border border-border bg-surface p-6">
        <div className="flex items-center gap-4 border-b border-border pb-6">
          <div className="flex size-12 items-center justify-center rounded-lg border border-border bg-surface-2 text-accent">
            <User className="size-6" aria-hidden="true" />
          </div>
          <div>
            <h1 id="profile-title" className="text-lg font-semibold text-foreground">
              Developer Profile & Identities
            </h1>
            <p className="text-xs text-text-muted">
              Sign-in methods linked to this account. Link a wallet to see the programs it registered.
            </p>
          </div>
        </div>

        {error && (
          <p role="alert" className="mt-4 rounded border border-danger/40 px-3 py-2 text-xs text-danger">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="mt-4 rounded border border-success/40 px-3 py-2 text-xs text-foreground">
            {notice}
          </p>
        )}

        <div className="mt-6 space-y-3">
          <h2 className="flex items-center gap-2 text-sm font-medium text-foreground">
            <ShieldCheck className="size-4 text-accent" aria-hidden="true" />
            Linked sign-in methods ({identities.length})
          </h2>

          <ul aria-label="Linked sign-in methods" className="divide-y divide-border rounded-md border border-border">
            {identities.map((identity) => (
              <li key={identity.id} className="flex items-center justify-between gap-3 p-3">
                <div className="flex items-center gap-3">
                  <span className="rounded border border-border bg-surface-2 p-2" aria-hidden="true">
                    {identity.provider === "github" ? <Github className="size-4" /> : <Wallet className="size-4 text-accent" />}
                  </span>
                  <div>
                    <div className="text-xs font-semibold capitalize text-foreground">{identity.provider}</div>
                    <div className="font-mono text-xs text-text-muted">{describe(identity)}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void unlink(identity)}
                  disabled={busy !== null}
                  aria-label={`Unlink ${identity.provider} ${describe(identity)}`}
                  className="inline-flex size-9 items-center justify-center rounded text-text-muted hover:bg-surface-2 hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
                >
                  {busy === `unlink:${identity.id}` ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Trash2 className="size-4" aria-hidden="true" />
                  )}
                </button>
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap gap-2 pt-2" role="group" aria-label="Link another sign-in method">
            {wallets
              .filter((w) => w.installed)
              .map((w) => (
                <button key={w.key} type="button" className={BUTTON} disabled={busy !== null} onClick={() => void linkWallet(w)}>
                  {busy === `wallet:${w.key}` ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Plus className="size-3.5" aria-hidden="true" />
                  )}
                  Link {w.name} wallet
                </button>
              ))}
            {!hasGitHub && (
              <button type="button" className={BUTTON} disabled={busy !== null} onClick={() => void linkGitHub()}>
                <Github className="size-3.5" aria-hidden="true" />
                Link GitHub
              </button>
            )}
          </div>
          {wallets.length > 0 && wallets.every((w) => !w.installed) && (
            <p className="text-xs text-text-muted">Install a Solana wallet (Phantom, Solflare or Backpack) to link one.</p>
          )}
        </div>
      </section>

      <section aria-labelledby="my-programs-title" className="space-y-3 rounded-lg border border-border bg-surface p-6">
        <h2 id="my-programs-title" className="text-sm font-medium text-foreground">
          Programs registered by your wallets
        </h2>
        {programs === null ? (
          <p role="alert" className="text-xs text-danger">The registry is unavailable right now.</p>
        ) : programs.length === 0 ? (
          <p className="text-xs text-text-muted">No programs registered by your linked wallets yet.</p>
        ) : (
          <ul aria-label="Your programs" className="divide-y divide-border rounded-md border border-border">
            {programs.map((p) => (
              <li key={p.programId} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                <span className="font-medium text-foreground">{p.programName}</span>
                <span className="font-mono text-text-muted">
                  {p.programId.slice(0, 6)}…{p.programId.slice(-6)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
