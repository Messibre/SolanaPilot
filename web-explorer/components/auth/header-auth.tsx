"use client";

import { ChevronDown, LogOut, User } from "lucide-react";
import Link from "next/link";
import { signOut, useSession } from "next-auth/react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { buttonClass } from "@/components/ui/button";
import { shortAddress } from "@/lib/format";
import { useSignInDialog } from "./auth-provider";

const BASE58_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** A "Sign in" button that opens the app-wide sign-in dialog. */
export function SignInButton({ variant = "plain" }: { variant?: "main" | "plain" }) {
  const { openSignIn } = useSignInDialog();
  return (
    <button type="button" onClick={openSignIn} className={buttonClass(variant)}>
      Sign in
    </button>
  );
}

const ITEM = "flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm hover:bg-surface-2 -outline-offset-2";

function AccountMenu({ onClose }: { onClose: (options: { giveFocusBack: boolean }) => void }) {
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus(), []);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") return onClose({ giveFocusBack: true });
    if (event.key === "Tab") return onClose({ giveFocusBack: false });
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const at = items.findIndex((item) => item === document.activeElement);
    items.at((at + (event.key === "ArrowDown" ? 1 : -1)) % items.length)?.focus();
  }

  return (
    <div
      ref={menu}
      role="menu"
      aria-label="Account"
      onKeyDown={onKeyDown}
      className="absolute right-0 z-50 mt-1 w-48 rounded-lg border border-control-border bg-surface p-1"
    >
      <Link role="menuitem" href="/profile" onClick={() => onClose({ giveFocusBack: false })} className={ITEM}>
        <User className="size-4 text-text-muted" aria-hidden="true" />
        Profile
      </Link>
      <button role="menuitem" type="button" onClick={() => void signOut({ redirectTo: "/" })} className={ITEM}>
        <LogOut className="size-4 text-text-muted" aria-hidden="true" />
        Sign out
      </button>
    </div>
  );
}

/** Header slot: "Sign in" when signed out, an account menu (Profile, Sign out) when signed in. */
export function HeaderAuth() {
  const { data: session, status } = useSession();
  const [isOpen, setIsOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onDown = (event: MouseEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setIsOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [isOpen]);

  if (status === "loading") return <div className="h-11 w-20 md:h-10" aria-hidden="true" />;
  if (status !== "authenticated" || !session?.user?.id) return <SignInButton />;

  const name = session.user.name ?? "";
  const isAddress = BASE58_ADDRESS.test(name);
  const display = isAddress ? shortAddress(name) : name || "Account";

  return (
    <div className="relative" ref={root}>
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label={`Account menu: ${display}`}
        onClick={() => setIsOpen((v) => !v)}
        className={buttonClass("plain", isAddress ? "font-mono font-normal! max-sm:px-3" : "max-sm:px-3")}
      >
        <span className="max-w-24 truncate sm:max-w-32">{display}</span>
        <ChevronDown className="size-4 text-text-muted max-sm:hidden" aria-hidden="true" />
      </button>
      {isOpen && (
        <AccountMenu
          onClose={({ giveFocusBack }) => {
            setIsOpen(false);
            if (giveFocusBack) button.current?.focus();
          }}
        />
      )}
    </div>
  );
}
