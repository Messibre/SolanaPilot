"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useTransition, type FormEvent } from "react";
import { buttonClass } from "@/components/ui/button";
import { EXPLORER_SORTS, explorerHref, parseExplorerView, type ExplorerView } from "@/lib/registry/explorer-url";

const CONTROL = "min-h-11 rounded-lg border border-control-border bg-surface text-base text-text placeholder:text-text-muted";

interface SearchFormProps {
  /** What the address says now. Without it there is no choice of the order. */
  view?: ExplorerView;
  /** Only one main button in a view. */
  isMain?: boolean;
}

/**
 * Search in the registry. It is a plain form that opens /explorer?search=…, so it works before and
 * without JavaScript. With JavaScript the page stays, and the address has no empty parts.
 */
export function SearchForm({ view, isMain = false }: SearchFormProps) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [isPending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { search, sort } = parseExplorerView(Object.fromEntries([...new FormData(event.currentTarget)].map(([k, v]) => [k, String(v)])));
    startTransition(() => router.push(explorerHref({ search, sort })));
  }

  return (
    <form ref={form} action="/explorer" method="get" role="search" onSubmit={onSubmit} aria-busy={isPending} className="flex flex-wrap gap-3">
      <div className="relative min-w-0 flex-1 basis-60">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-muted" aria-hidden="true" />
        <input
          type="search"
          name="search"
          key={view?.search}
          defaultValue={view?.search}
          maxLength={100}
          autoComplete="off"
          spellCheck={false}
          aria-label="Search programs"
          placeholder="Name, description or address"
          className={`${CONTROL} w-full pl-10 pr-3`}
        />
      </div>
      {view && (
        <select
          name="sort"
          key={`sort-${view.sort}`}
          defaultValue={view.sort}
          aria-label="Sort programs"
          onChange={() => form.current?.requestSubmit()}
          className={`${CONTROL} max-sm:flex-1 px-3`}
        >
          {EXPLORER_SORTS.map((sort) => (
            <option key={sort.value} value={sort.value}>
              {sort.label}
            </option>
          ))}
        </select>
      )}
      <button type="submit" className={buttonClass(isMain ? "main" : "plain", "min-w-24 md:min-h-11")}>
        {isPending ? "Searching…" : "Search"}
      </button>
    </form>
  );
}
