import type { Metadata } from "next";
import { Late, LoadingList } from "@/components/late";
import { ExplorerResults } from "@/components/registry/explorer-results";
import { SearchForm } from "@/components/registry/search-form";
import { PageHeader } from "@/components/site/page-header";
import { NETWORK } from "@/lib/format";
import { explorerHref, parseExplorerView } from "@/lib/registry/explorer-url";
import { loadRegistry } from "@/lib/registry/load";
import { pageMetadata } from "@/lib/site";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const { search, page } = parseExplorerView(await searchParams);
  const title = search ? `Programs with “${search}”` : page > 1 ? `Registry explorer, page ${page}` : "Registry explorer";
  return {
    ...pageMetadata({
      title,
      description: `Find Solana programs that people built and registered on ${NETWORK}. See who registered them and who controls them.`,
      path: explorerHref({ page: search ? 1 : page }),
    }),
    // A list of search results is of no use in a search engine, and strangers could choose its title.
    ...(search ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function ExplorerPage({ searchParams }: { searchParams: SearchParams }) {
  const view = parseExplorerView(await searchParams);
  const registry = loadRegistry();
  return (
    <div className="wrap">
      <PageHeader title="Registry explorer">
        Programs that people registered on Solana {NETWORK}. Names and descriptions come from the person who registered the program. Nobody
        has checked them. Open a program to see what the network says about it.
      </PageHeader>
      <div className="mb-8">
        <SearchForm view={view} />
      </div>
      <Late key={explorerHref(view)} work={registry} placeholder={<LoadingList />}>
        {(loaded) => <ExplorerResults registry={loaded} view={view} />}
      </Late>
    </div>
  );
}
