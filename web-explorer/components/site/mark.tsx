import { MARK_NEEDLE } from "@/lib/site/mark";

/** The logo: a ring and a needle in the color of the text around it. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="12" r="8.75" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path fillRule="evenodd" d={MARK_NEEDLE} />
    </svg>
  );
}
