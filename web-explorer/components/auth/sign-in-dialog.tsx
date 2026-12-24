"use client";

import { Github, Loader2, Wallet, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { buttonClass } from "@/components/ui/button";
import { useSignIn, type SignInStatus } from "./use-sign-in";
import { detectWallets, type WalletKey, type WalletOption } from "./wallet";

const STATUS_TEXT: Record<Exclude<SignInStatus, "idle">, string> = {
  connecting: "Connecting to your wallet…",
  signing: "Waiting for your signature in the wallet…",
  verifying: "Checking the signature…",
  redirecting: "Opening GitHub…",
};

const FOCUSABLE = 'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/** Moves the focus in, keeps it inside, stops the page behind from scrolling, and gives the focus back. */
function useModal(dialog: RefObject<HTMLDivElement | null>, onEscape: () => void) {
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    dialog.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => {
      document.body.style.overflow = overflow;
      opener?.focus();
    };
  }, [dialog]);

  return (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onEscape();
      return;
    }
    const items = Array.from(dialog.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    const [from, to] = event.shiftKey ? [items.at(0), items.at(-1)] : [items.at(-1), items.at(0)];
    if (event.key !== "Tab" || !to || document.activeElement !== from) return;
    event.preventDefault();
    to.focus();
  };
}

const CHOICE = "flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left text-base disabled:cursor-not-allowed";

function WalletChoices({ wallets, isBusy, onChoose }: { wallets: WalletOption[]; isBusy: boolean; onChoose: (key: WalletKey) => void }) {
  return (
    <div role="group" aria-label="Solana wallets" className="mt-1">
      {wallets.map((w) => (
        <button
          key={w.key}
          type="button"
          disabled={isBusy || !w.installed}
          onClick={() => onChoose(w.key)}
          className={`${CHOICE} hover:bg-surface-2 disabled:bg-transparent disabled:text-text-muted`}
        >
          <Wallet className="size-4 text-text-muted" aria-hidden="true" />
          {w.name}
          <span className="ml-auto text-sm text-text-muted">{w.installed ? "Ready" : "Not installed"}</span>
        </button>
      ))}
    </div>
  );
}

function DialogHead({ onClose }: { onClose: () => void }) {
  return (
    <>
      <div className="flex items-center justify-between">
        <h2 id="sign-in-title" className="text-lg">
          Sign in
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sign-in dialog"
          className="-mr-2 inline-flex size-11 items-center justify-center rounded-lg text-text-muted hover:bg-surface-2 hover:text-text"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      <p id="sign-in-desc" className="mt-1 text-sm text-text-muted">
        You only need this to see your own programs. A wallet asks you to sign a message. It never sends a transaction, and it costs nothing.
      </p>
    </>
  );
}

function Progress({ status, error }: { status: SignInStatus; error: string | null }) {
  return (
    <>
      <div aria-live="polite" className="text-sm text-text-muted">
        {status !== "idle" && (
          <span className="mt-4 flex items-center gap-2">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            {STATUS_TEXT[status]}
          </span>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-4 text-sm text-danger">
          {error}
        </p>
      )}
    </>
  );
}

function DialogBody({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDivElement>(null);
  const { status, error, withWallet, withGitHub } = useSignIn(onClose);
  const [wallets] = useState(detectWallets);
  const isBusy = status !== "idle";
  const close = () => {
    if (status !== "verifying") onClose(); // do not abandon an in-flight verification
  };
  const onKeyDown = useModal(dialog, close);
  // The pressed button is disabled now and would lose the focus to the page behind.
  useEffect(() => {
    if (isBusy) dialog.current?.focus();
  }, [isBusy]);

  return (
    <div className="fixed inset-0 z-50 flex overflow-y-auto bg-black/60 p-4" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-labelledby="sign-in-title"
        aria-describedby="sign-in-desc"
        onKeyDown={onKeyDown}
        className="m-auto w-full max-w-sm rounded-lg border border-control-border bg-surface p-5 focus:outline-none"
      >
        <DialogHead onClose={close} />
        <button type="button" data-autofocus disabled={isBusy} onClick={() => void withGitHub()} className={buttonClass("plain", "mt-5 w-full")}>
          <Github className="size-4" aria-hidden="true" />
          Continue with GitHub
        </button>
        <p className="mt-5 text-sm text-text-muted">Or with a Solana wallet</p>
        <WalletChoices wallets={wallets} isBusy={isBusy} onChoose={(key) => void withWallet(key)} />
        {wallets.every((w) => !w.installed) && (
          <p role="note" className="mt-3 text-sm text-text-muted">
            No Solana wallet found in this browser. Install Phantom, Solflare or Backpack and load this page again, or continue with GitHub.
          </p>
        )}
        <Progress status={status} error={error} />
      </div>
    </div>
  );
}

/** One sign-in dialog for the whole app (F-01, F-02, F-22): GitHub and Solana wallets. It starts fresh each time it opens. */
export function SignInDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return open ? <DialogBody onClose={onClose} /> : null;
}
