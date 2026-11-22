"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { signOut, useSession } from "next-auth/react";
import { ChevronDown, LogOut, User } from "lucide-react";
import { useSignInDialog } from "./auth-provider";
import { shortAddress } from "./wallet";

const BASE58_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** A "Sign in" button that opens the app-wide sign-in dialog. */
export function SignInButton({ label = "Sign in", className }: { label?: string; className?: string }) {
  const { openSignIn } = useSignInDialog();
  return (
    <button
      type="button"
      onClick={openSignIn}
      className={
        className ??
        "inline-flex h-11 md:h-9 items-center justify-center rounded-md border border-border bg-surface px-3 text-xs font-medium text-foreground hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors"
      }
    >
      {label}
    </button>
  );
}

/** Header slot: "Sign in" when signed out, an account menu (Profile, Sign out) when signed in. */
export function HeaderAuth() {
  const { data: session, status } = useSession();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => document.removeEventListener("mousedown", onDown);
  }, [menuOpen]);

  if (status === "loading") {
    return <div className="h-11 md:h-9 w-20 rounded-md bg-surface-2" aria-hidden="true" />;
  }
  if (status !== "authenticated" || !session?.user?.id) {
    return <SignInButton />;
  }

  const name = session.user.name ?? "";
  const display = BASE58_ADDRESS.test(name) ? shortAddress(name) : name || "Account";

  const closeMenu = () => {
    setMenuOpen(false);
    buttonRef.current?.focus();
  };

  return (
    <div className="relative" ref={menuRef}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-label={`Account menu: ${display}`}
        onClick={() => setMenuOpen((v) => !v)}
        className="inline-flex h-11 md:h-9 items-center gap-1.5 rounded-md border border-border bg-surface px-3 font-mono text-xs font-medium text-foreground hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        {display}
        <ChevronDown className="size-3.5" aria-hidden="true" />
      </button>
      {menuOpen && (
        <div
          role="menu"
          aria-label="Account"
          onKeyDown={(e) => {
            if (e.key === "Escape") closeMenu();
          }}
          className="absolute right-0 z-50 mt-1 w-44 rounded-md border border-border bg-surface p-1 shadow-lg"
        >
          <Link
            role="menuitem"
            href="/profile"
            onClick={() => setMenuOpen(false)}
            className="flex items-center gap-2 rounded px-2 py-2 text-xs text-foreground hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <User className="size-3.5" aria-hidden="true" />
            Profile
          </Link>
          <button
            role="menuitem"
            type="button"
            onClick={() => void signOut({ redirectTo: "/" })}
            className="flex w-full items-center gap-2 rounded px-2 py-2 text-left text-xs text-foreground hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <LogOut className="size-3.5" aria-hidden="true" />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
