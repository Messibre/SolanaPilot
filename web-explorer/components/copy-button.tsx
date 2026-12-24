"use client";

import { Check, Copy, X } from "lucide-react";
import { useEffect, useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type State = "ready" | "copied" | "failed";

const TEXT: Record<State, string> = { ready: "Copy", copied: "Copied", failed: "Not copied" };
const ICON = { ready: Copy, copied: Check, failed: X };

interface CopyButtonProps {
  text: string;
  /** What is copied: "program ID of tip_jar". */
  label: string;
  hasText?: boolean;
  className?: string;
}

export function CopyButton({ text, label, hasText = false, className }: CopyButtonProps) {
  const [state, setState] = useState<State>("ready");
  const Icon = ICON[state];

  useEffect(() => {
    if (state === "ready") return;
    const timer = setTimeout(() => setState("ready"), 2500);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed"); // the browser refused: the text can still be selected by hand
    }
  }

  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={`Copy ${label}`}
      title={`Copy ${label}`}
      className={cn(
        hasText
          ? buttonClass("plain", "shrink-0")
          : "relative z-10 inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-text-muted hover:bg-surface-2 hover:text-text md:size-8",
        className,
      )}
    >
      <Icon className="size-4" aria-hidden="true" />
      {hasText && <span className="hidden sm:inline">{TEXT[state]}</span>}
      <span className="sr-only" aria-live="polite">
        {state === "ready" ? "" : TEXT[state]}
      </span>
    </button>
  );
}
