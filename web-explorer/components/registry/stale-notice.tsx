/** Says that the network does not answer and how old the shown registry is. */
export function StaleNotice({ readAt }: { readAt: string }) {
  const time = new Date(readAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
  return (
    <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs sm:text-sm text-foreground">
      The Solana network does not answer right now. This is the registry as it was on <time dateTime={readAt}>{time} UTC</time>.
    </p>
  );
}
