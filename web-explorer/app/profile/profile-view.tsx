"use client";

import { Github, Loader2, Plus, Wallet } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ShortAddress } from "@/components/address";
import { Notice } from "@/components/notice";
import { buttonClass } from "@/components/ui/button";
import { programHref } from "@/lib/registry/explorer-url";
import { describe, useIdentities, type ProfileIdentity } from "./use-identities";

const PROVIDER_NAME: Record<string, string> = { solana: "Solana wallet", github: "GitHub" };
const Spinner = () => <Loader2 className="size-4 animate-spin" aria-hidden="true" />;

interface ProfileViewProps {
  initialIdentities: ProfileIdentity[];
  /** Resolved on the server from the user's linked wallets; null = registry unavailable. */
  programs: { programId: string; programName: string }[] | null;
  linkError: string | null;
}

function IdentityRow({ identity, busy, onUnlink }: { identity: ProfileIdentity; busy: string | null; onUnlink: () => void }) {
  const Icon = identity.provider === "github" ? Github : Wallet;
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border py-4">
      <div className="flex items-center gap-3">
        <Icon className="size-4 text-text-muted" aria-hidden="true" />
        <div>
          <p>{PROVIDER_NAME[identity.provider] ?? identity.provider}</p>
          <p className="font-mono text-sm text-text-muted">{describe(identity)}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={onUnlink}
        disabled={busy !== null}
        aria-label={`Unlink ${identity.provider} ${describe(identity)}`}
        className={buttonClass()}
      >
        {busy === `unlink:${identity.id}` && <Spinner />}
        Unlink
      </button>
    </li>
  );
}

function LinkButton({ isBusy, isDisabled, onClick, children }: { isBusy: boolean; isDisabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={buttonClass()} disabled={isDisabled} onClick={onClick}>
      {isBusy ? <Spinner /> : <Plus className="size-4" aria-hidden="true" />}
      {children}
    </button>
  );
}

function SignInMethods({ initial, linkError }: { initial: ProfileIdentity[]; linkError: string | null }) {
  const { identities, wallets, busy, notice, error, linkWallet, linkGitHub, unlink } = useIdentities(initial, linkError);
  const installed = wallets.filter((w) => w.installed);
  return (
    <section aria-labelledby="methods-title">
      <h2 id="methods-title" className="text-lg">
        Sign-in methods
      </h2>
      <p className="mt-1 max-w-[60ch] text-sm text-text-muted">Each of them opens this account. You cannot remove the last one.</p>
      {error && (
        <Notice role="alert" isError className="mt-4">
          {error}
        </Notice>
      )}
      {notice && <Notice className="mt-4">{notice}</Notice>}
      <ul aria-label="Linked sign-in methods" className="mt-4 border-t border-border">
        {identities.map((identity) => (
          <IdentityRow key={identity.id} identity={identity} busy={busy} onUnlink={() => void unlink(identity)} />
        ))}
      </ul>
      <div className="mt-6 flex flex-wrap gap-3" role="group" aria-label="Link another sign-in method">
        {installed.map((w) => (
          <LinkButton key={w.key} isBusy={busy === `wallet:${w.key}`} isDisabled={busy !== null} onClick={() => void linkWallet(w)}>
            Link {w.name} wallet
          </LinkButton>
        ))}
        {!identities.some((i) => i.provider === "github") && (
          <LinkButton isBusy={busy === "github"} isDisabled={busy !== null} onClick={() => void linkGitHub()}>
            Link GitHub
          </LinkButton>
        )}
      </div>
      {wallets.length > 0 && installed.length === 0 && (
        <p className="mt-4 text-sm text-text-muted">To link a wallet, install Phantom, Solflare or Backpack in this browser and load the page again.</p>
      )}
    </section>
  );
}

function Programs({ programs }: { programs: ProfileViewProps["programs"] }) {
  return (
    <section aria-labelledby="my-programs-title">
      <h2 id="my-programs-title" className="text-lg">
        Your programs
      </h2>
      <p className="mt-1 text-sm text-text-muted">Registered by the wallets linked to this account.</p>
      {programs === null ? (
        <Notice role="alert" isError className="mt-4">
          The Solana network does not answer, so your programs cannot be shown. Try again in a minute.
        </Notice>
      ) : programs.length === 0 ? (
        <p className="mt-4 border-t border-border pt-4 text-text-muted">No programs registered by your linked wallets yet.</p>
      ) : (
        <ul aria-label="Your programs" className="mt-4 border-t border-border">
          {programs.map((p) => (
            <li key={p.programId} className="relative flex min-h-14 flex-wrap items-center justify-between gap-x-4 border-b border-border py-3">
              <Link href={programHref(p.programId)} prefetch={false} className="font-semibold text-accent-text after:absolute after:inset-0 hover:underline">
                {p.programName}
              </Link>
              <ShortAddress address={p.programId} className="text-sm text-text-muted" />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ProfileView({ initialIdentities, programs, linkError }: ProfileViewProps) {
  return (
    <div className="grid items-start gap-14 lg:grid-cols-2 lg:gap-16">
      <SignInMethods initial={initialIdentities} linkError={linkError} />
      <Programs programs={programs} />
    </div>
  );
}
