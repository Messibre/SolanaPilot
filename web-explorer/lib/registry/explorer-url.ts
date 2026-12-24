import { parseProgramsQuery, type SortOption } from "./index";

/** What the explorer shows lives in its address, so that every search can be shared. */
export interface ExplorerView {
  search: string;
  sort: SortOption;
  /** Starts at 1. */
  page: number;
}

export const EXPLORER_PAGE_SIZE = 20;

/** The numbers of deployments are claims, so the page does not offer to sort by them. The API still can. */
export const EXPLORER_SORTS = [
  { value: "recent", label: "Newest first" },
  { value: "name", label: "Name, A to Z" },
] as const;

type SearchParams = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);

/** Reads the address of the explorer. Unknown and wrong values become the defaults. */
export function parseExplorerView(params: SearchParams): ExplorerView {
  const query = parseProgramsQuery({ search: first(params.search), sort: first(params.sort) });
  const page = Number(first(params.page));
  return {
    search: (query.ok && query.data.search) || "",
    sort: query.ok ? query.data.sort : "recent",
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
  };
}

/** The shortest address that shows this view. */
export function explorerHref(view: Partial<ExplorerView>): string {
  const params = new URLSearchParams();
  const search = view.search?.trim();
  if (search) params.set("search", search);
  if (view.sort && view.sort !== "recent") params.set("sort", view.sort);
  if (view.page && view.page > 1) params.set("page", String(view.page));
  const query = params.toString();
  return query ? `/explorer?${query}` : "/explorer";
}

export const programHref = (programId: string): string => `/program/${programId}`;
