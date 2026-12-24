import Link from "next/link";
import { Notice, StaleNotice } from "@/components/notice";
import { buttonClass } from "@/components/ui/button";
import { queryPrograms, type RegistrySnapshot } from "@/lib/registry";
import { explorerHref, EXPLORER_PAGE_SIZE, type ExplorerView } from "@/lib/registry/explorer-url";
import type { RegistryLoad } from "@/lib/registry/load";
import { EmptyRegistry, Message, NoRegistry } from "./message";
import { Pagination } from "./pagination";
import { ProgramTable } from "./program-table";

/** The page of results for a view. A page number after the end shows the last page. */
function select(registry: RegistrySnapshot, view: ExplorerView) {
  const query = (page: number) =>
    queryPrograms(registry, { search: view.search, sort: view.sort, pageSize: EXPLORER_PAGE_SIZE, offset: (page - 1) * EXPLORER_PAGE_SIZE });
  const pages = Math.max(1, Math.ceil(query(1).total / EXPLORER_PAGE_SIZE));
  const page = Math.min(view.page, pages);
  return { view: { ...view, page }, result: query(page) };
}

function NothingFound({ search }: { search: string }) {
  return (
    <Message
      role="status"
      title="No matching programs"
      action={
        <Link href="/explorer" className={buttonClass()}>
          Show all programs
        </Link>
      }
    >
      Nothing in the registry contains “{search}”. The search looks in names, descriptions, program IDs and the wallets that registered them.
    </Message>
  );
}

export function ExplorerResults({ registry, view: asked }: { registry: RegistryLoad; view: ExplorerView }) {
  if (!registry.ok) return <NoRegistry code={registry.code} retryHref={explorerHref(asked)} />;
  const { view, result } = select(registry, asked);
  return (
    <>
      <div className="space-y-3 empty:hidden [&:not(:empty)]:mb-6">
        {registry.isStale && <StaleNotice readAt={registry.readAt} />}
        {registry.skipped > 0 && (
          <Notice>{registry.skipped === 1 ? "1 entry could not be read" : `${registry.skipped} entries could not be read`} and {registry.skipped === 1 ? "is" : "are"} not shown.</Notice>
        )}
      </div>
      {registry.entries.length === 0 ? (
        <EmptyRegistry />
      ) : result.total === 0 ? (
        <NothingFound search={view.search} />
      ) : (
        <>
          {view.search && (
            <p role="status" className="mb-2 text-sm text-text-muted">
              {result.total === 1 ? "1 program contains" : `${result.total} programs contain`} “{view.search}”.{" "}
              <Link href={explorerHref({ sort: view.sort })} className="link inline-block py-1">
                Show all
              </Link>
            </p>
          )}
          <ProgramTable programs={result.programs} label="Registered programs" />
          <Pagination view={view} result={result} />
        </>
      )}
    </>
  );
}
