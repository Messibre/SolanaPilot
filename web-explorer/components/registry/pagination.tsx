import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import type { ProgramsResponse } from "@/lib/registry";
import { explorerHref, type ExplorerView } from "@/lib/registry/explorer-url";

/** "Showing 21–40 of 57" and links to the pages beside this one. */
export function Pagination({ view, result }: { view: ExplorerView; result: ProgramsResponse }) {
  const { offset, pageSize, total } = result;
  const last = Math.min(offset + pageSize, total);
  return (
    <nav aria-label="Pagination" className="mt-6 flex flex-wrap items-center justify-between gap-4">
      <p className="text-sm text-text-muted">
        Showing {offset + 1}–{last} of {total}
      </p>
      {total > pageSize && (
        <div className="flex gap-3">
          {offset > 0 && (
            <Link href={explorerHref({ ...view, page: view.page - 1 })} className={buttonClass()}>
              <ChevronLeft className="-ml-1 size-4" aria-hidden="true" />
              Previous page
            </Link>
          )}
          {last < total && (
            <Link href={explorerHref({ ...view, page: view.page + 1 })} className={buttonClass()}>
              Next page
              <ChevronRight className="-mr-1 size-4" aria-hidden="true" />
            </Link>
          )}
        </div>
      )}
    </nav>
  );
}
