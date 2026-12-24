import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** What a step can be. The same marks mean the same thing in the panel and here (docs/DESIGN.md). */
export type StepState = "todo" | "yours" | "done" | "failed" | "skipped";

const COLOR: Record<StepState, string> = {
  todo: "text-control-border",
  yours: "text-accent",
  done: "text-success",
  failed: "text-danger",
  skipped: "text-control-border",
};

/** The mark of a step. The text beside it always says the state in words too. */
export function StepMark({ state, className }: { state: StepState; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={cn("size-4 shrink-0", COLOR[state], className)} fill="currentColor" aria-hidden="true">
      {state === "done" && <circle cx="8" cy="8" r="6" />}
      {state === "failed" && <rect x="2.5" y="2.5" width="11" height="11" />}
      {state === "skipped" && <rect x="3" y="7.25" width="10" height="1.5" />}
      {(state === "todo" || state === "yours") && <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.75" />}
      {state === "yours" && <circle cx="8" cy="8" r="2.75" />}
    </svg>
  );
}

export function Path({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <ol aria-label={label} className={cn("path", className)}>
      {children}
    </ol>
  );
}

export function PathItem({ state, children, className }: { state: StepState; children: ReactNode; className?: string }) {
  return (
    <li className={className}>
      <StepMark state={state} className="path-mark" />
      {children}
    </li>
  );
}
