import { cn } from "@/lib/utils";

const BASE =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold " +
  "disabled:cursor-not-allowed disabled:opacity-60 md:min-h-10";

const VARIANTS = {
  /** The one main action of a view. */
  main: "bg-accent text-accent-fg underline-offset-4 hover:underline active:opacity-90",
  /** Everything else. */
  plain: "border border-control-border bg-surface text-text hover:bg-surface-2 active:bg-border",
};

/** The classes of a button, for a button or a link. */
export function buttonClass(variant: keyof typeof VARIANTS = "plain", className?: string): string {
  return cn(BASE, VARIANTS[variant], className);
}
