import { Suspense, type ReactNode } from "react";

interface LateProps<T> {
  /** Work that has already started and never fails. */
  work: Promise<T>;
  children: (value: T) => ReactNode;
  placeholder: ReactNode;
  waitMs?: number;
}

const sleep = (ms: number) => new Promise<undefined>((resolve) => setTimeout(resolve, ms));

async function Arrived<T>({ work, children }: Pick<LateProps<T>, "work" | "children">) {
  return children(await work);
}

/**
 * Shows what depends on the network. Usually the answer is there at once and is part of the page, also
 * for browsers without JavaScript. When it takes longer, the page is sent first, with a placeholder.
 */
export async function Late<T>({ work, children, placeholder, waitMs = 500 }: LateProps<T>) {
  const early = await Promise.race([work.then((value) => ({ value })), sleep(waitMs)]);
  if (early) return children(early.value);
  return (
    <Suspense
      fallback={
        <>
          {placeholder}
          <noscript>
            <p className="mt-4 text-sm">The network is slow. Load this page again in a few seconds.</p>
          </noscript>
        </>
      }
    >
      <Arrived work={work}>{children}</Arrived>
    </Suspense>
  );
}

/** Quiet lines in the place of a list that is on its way. */
export function LoadingList({ rows = 6 }: { rows?: number }) {
  return (
    <div role="status">
      <p className="text-sm text-text-muted">Reading the registry from the network…</p>
      <div aria-hidden="true" className="mt-4 border-t border-border">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="space-y-2 border-b border-border py-5">
            <div className="placeholder h-5 w-40" />
            <div className="placeholder h-4 w-full max-w-md" />
          </div>
        ))}
      </div>
    </div>
  );
}
