import type { ReactNode } from "react";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

interface NoticeProps {
  role?: "alert" | "status";
  isError?: boolean;
  children: ReactNode;
  className?: string;
}

/** A message about the page. `alert` is read out at once; the red line is only for something that did not work. */
export function Notice({ role = "status", isError = false, children, className }: NoticeProps) {
  return (
    <div role={role} className={cn("rounded-lg border bg-surface px-4 py-3 text-sm", isError ? "border-danger" : "border-control-border", className)}>
      {children}
    </div>
  );
}

/** Says that the network does not answer and how old the shown registry is. */
export function StaleNotice({ readAt }: { readAt: string }) {
  return (
    <Notice>
      The Solana network does not answer right now. This is the registry as it was on <time dateTime={readAt}>{formatDateTime(readAt)}</time>.
    </Notice>
  );
}
