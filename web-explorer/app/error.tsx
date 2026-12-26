"use client";

import Link from "next/link";
import { buttonClass } from "@/components/ui/button";

/** Shown inside the normal page when something broke that nobody expected. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="wrap">
      <div role="alert" className="py-10 md:py-14">
        <h1 className="text-xl md:text-2xl">This page did not work</h1>
        <p className="mt-3 max-w-[68ch] text-text-muted">
          Something went wrong on our side. Nothing was changed, neither in your account nor on the network. Try again, or come back later.
        </p>
        {error.digest && (
          <p className="mt-3 text-sm text-text-muted">
            Tell us this number if you report it: <span className="font-mono">{error.digest}</span>
          </p>
        )}
        <div className="mt-8 flex flex-wrap gap-3">
          <button type="button" onClick={reset} className={buttonClass("main")}>
            Try again
          </button>
          <Link href="/" className={buttonClass()}>
            Go to the home page
          </Link>
        </div>
      </div>
    </div>
  );
}
