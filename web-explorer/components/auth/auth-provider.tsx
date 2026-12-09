"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { SessionProvider } from "next-auth/react";
import { SignInDialog } from "./sign-in-dialog";

interface SignInDialogContextValue {
  openSignIn: () => void;
}

const SignInDialogContext = createContext<SignInDialogContextValue | null>(null);

/** Session + the single app-wide sign-in dialog. Mounted once in the root layout. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const openSignIn = useCallback(() => setOpen(true), []);
  const value = useMemo(() => ({ openSignIn }), [openSignIn]);

  return (
    <SessionProvider refetchOnWindowFocus={false}>
      <SignInDialogContext.Provider value={value}>
        {children}
        <SignInDialog open={open} onClose={() => setOpen(false)} />
      </SignInDialogContext.Provider>
    </SessionProvider>
  );
}

export function useSignInDialog(): SignInDialogContextValue {
  const ctx = useContext(SignInDialogContext);
  if (!ctx) throw new Error("useSignInDialog must be used inside <AuthProvider>");
  return ctx;
}
