"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { signIn, useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Github, Loader2, Wallet, X } from "lucide-react";
import { detectWallets, requestWalletSignature, WalletFlowError, type WalletKey, type WalletOption } from "./wallet";
import { SIGN_IN_STATEMENT } from "@/lib/siws/format";

type Status = "idle" | "connecting" | "signing" | "verifying" | "redirecting";

const STATUS_TEXT: Record<Exclude<Status, "idle">, string> = {
  connecting: "Connecting to your wallet…",
  signing: "Waiting for your signature in the wallet…",
  verifying: "Verifying signature…",
  redirecting: "Redirecting to GitHub…",
};

const FOCUSABLE = 'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

interface SignInDialogProps {
  open: boolean;
  onClose: () => void;
}

/**
 * One sign-in dialog for the whole app (F-01, F-02, F-22): GitHub + Solana wallets.
 * Accessible: focus moves in on open, Tab is trapped, Escape closes, focus returns to the opener.
 */
export function SignInDialog({ open, onClose }: SignInDialogProps) {
  const router = useRouter();
  const { update } = useSession();
  const dialogRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const [wallets, setWallets] = useState<WalletOption[]>([]);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const busy = status !== "idle";

  const close = useCallback(() => {
    if (status === "verifying") return; // do not abandon an in-flight verification
    onClose();
  }, [onClose, status]);

  // Open: remember the opener, detect wallets, move focus into the dialog.
  useEffect(() => {
    if (!open) return;
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setWallets(detectWallets());
    setStatus("idle");
    setError(null);
    const t = window.setTimeout(() => {
      dialogRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    }, 0);
    return () => {
      window.clearTimeout(t);
      returnFocusRef.current?.focus();
    };
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
      return;
    }
    if (e.key !== "Tab" || !dialogRef.current) return;
    const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  async function withWallet(key: WalletKey) {
    setError(null);
    try {
      const signed = await requestWalletSignature(key, SIGN_IN_STATEMENT, (step) => setStatus(step));
      setStatus("verifying");
      const result = await signIn("solana", {
        message: signed.message,
        signature: signed.signature,
        redirect: false,
      });
      // Trust the returned result, not the HTTP status (F-02).
      if (!result || result.error || !result.ok) {
        setStatus("idle");
        setError(
          result?.error === "RateLimited"
            ? "Too many sign-in attempts. Please wait a minute and try again."
            : "Your wallet signature could not be verified. Please try again.",
        );
        return;
      }
      // Refresh the client session explicitly; signIn's own background refresh was seen not to land
      // under heavy load, leaving the header signed out although the session cookie was set.
      await update();
      setStatus("idle");
      onClose();
      router.refresh();
    } catch (err) {
      setStatus("idle");
      setError(err instanceof WalletFlowError ? err.message : "Sign-in failed. Please try again.");
    }
  }

  async function withGitHub() {
    setError(null);
    setStatus("redirecting");
    try {
      await signIn("github", { redirectTo: window.location.href });
    } catch {
      setStatus("idle");
      setError("Could not start GitHub sign-in. Please try again.");
    }
  }

  if (!open) return null;

  const noWallets = wallets.length > 0 && wallets.every((w) => !w.installed);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sign-in-title"
        aria-describedby="sign-in-desc"
        onKeyDown={onKeyDown}
        className="w-full max-w-sm space-y-4 rounded-lg border border-border bg-surface p-5 text-foreground shadow-xl"
      >
        <div className="flex items-center justify-between">
          <h2 id="sign-in-title" className="text-base font-semibold">
            Sign in
          </h2>
          <button
            type="button"
            onClick={close}
            aria-label="Close sign-in dialog"
            className="inline-flex size-9 items-center justify-center rounded-md text-text-muted hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <p id="sign-in-desc" className="text-xs text-text-muted">
          Use GitHub or a Solana wallet. Wallet sign-in asks you to sign a message; it never sends a transaction.
        </p>

        <button
          type="button"
          data-autofocus
          disabled={busy}
          onClick={() => void withGitHub()}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-md border border-border bg-surface-2 text-sm font-medium hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
        >
          <Github className="size-4" aria-hidden="true" />
          Continue with GitHub
        </button>

        <div className="space-y-2" role="group" aria-label="Solana wallets">
          {wallets.map((w) => (
            <button
              key={w.key}
              type="button"
              disabled={busy || !w.installed}
              onClick={() => void withWallet(w.key)}
              className="flex h-11 w-full items-center justify-between rounded-md border border-border px-3 text-sm hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
            >
              <span className="flex items-center gap-2">
                <Wallet className="size-4 text-accent" aria-hidden="true" />
                {w.name}
              </span>
              <span className="text-[11px] text-text-muted">{w.installed ? "Detected" : "Not installed"}</span>
            </button>
          ))}
        </div>

        {noWallets && (
          <p role="note" className="rounded-md border border-border bg-surface-2 px-3 py-2 text-xs text-text-muted">
            No Solana wallet found in this browser. Install Phantom, Solflare or Backpack, then reload this page — or
            continue with GitHub.
          </p>
        )}

        <div aria-live="polite" className="min-h-5 text-xs">
          {busy && (
            <span className="inline-flex items-center gap-2 text-text-muted">
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              {STATUS_TEXT[status as Exclude<Status, "idle">]}
            </span>
          )}
        </div>
        {error && (
          <p role="alert" className="rounded-md border border-danger/40 px-3 py-2 text-xs text-danger">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
