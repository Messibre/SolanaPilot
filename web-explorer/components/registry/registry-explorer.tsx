"use client";

import { useState, useDeferredValue, useEffect, useCallback, useRef } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { StatsBar } from "./stats-bar";
import { SearchControls } from "./search-controls";
import { ProgramTable } from "./program-table";
import { SkeletonGrid, SkeletonStats } from "./skeleton-cards";
import { EmptyNoPrograms, EmptyNoResults } from "./empty-states";
import { ErrorState } from "./error-state";
import { MOCK_PROGRAMS } from "@/lib/mock-data";
import {
  PAGE_SIZES,
  REGISTRY_ERROR_TEXT,
  isRegistryErrorCode,
  queryPrograms,
  type ProgramsResponse,
  type RegistryErrorCode,
  type SortOption,
} from "@/lib/registry";

type DataSource = "loading" | "live" | "mock" | "error";

interface Query {
  search: string;
  sort: SortOption;
  pageSize: number;
  offset: number;
}

/**
 * Registry explorer. All chain data comes from `/api/programs` (server-side reads, F-04).
 * Demo rows are shown ONLY when the server reports the RPC as unreachable (F-23).
 */
export function RegistryExplorer() {
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOption, setSortOption] = useState<SortOption>("recent");
  const [pageSize, setPageSize] = useState<number>(20);
  const [offset, setOffset] = useState(0);
  const [dataSource, setDataSource] = useState<DataSource>("loading");
  const [errorCode, setErrorCode] = useState<RegistryErrorCode | null>(null);
  const [page, setPage] = useState<ProgramsResponse | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const requestRef = useRef<AbortController | null>(null);

  const deferredSearch = useDeferredValue(searchQuery);

  const load = useCallback(async (q: Query) => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setDataSource((prev) => (prev === "live" ? prev : "loading"));

    const params = new URLSearchParams({
      pageSize: String(q.pageSize),
      offset: String(q.offset),
      sort: q.sort,
    });
    if (q.search.trim()) params.set("search", q.search.trim());

    let code: RegistryErrorCode = "decode_failed";
    try {
      const res = await fetch(`/api/programs?${params.toString()}`, { signal: controller.signal });
      const body: unknown = await res.json();
      if (res.ok) {
        setPage(body as ProgramsResponse);
        setErrorCode(null);
        setDataSource("live");
        return;
      }
      const maybeCode = (body as { error?: { code?: unknown } })?.error?.code;
      code = isRegistryErrorCode(maybeCode) ? maybeCode : "decode_failed";
    } catch (err) {
      if (controller.signal.aborted) return;
      // Our own server did not answer: from the user's point of view the chain is unreachable.
      code = err instanceof TypeError ? "rpc_unreachable" : "decode_failed";
    }

    setErrorCode(code);
    if (code === "rpc_unreachable") {
      setPage(queryPrograms(MOCK_PROGRAMS, { ...q, search: q.search.trim() || undefined }));
      setDataSource("mock");
    } else {
      setPage(null);
      setDataSource("error");
    }
  }, []);

  useEffect(() => {
    void load({ search: deferredSearch, sort: sortOption, pageSize, offset });
  }, [load, deferredSearch, sortOption, pageSize, offset, reloadToken]);

  useEffect(() => () => requestRef.current?.abort(), []);

  const retry = useCallback(() => {
    setDataSource("loading");
    setReloadToken((n) => n + 1);
  }, []);

  const onSearchChange = useCallback((value: string) => {
    setSearchQuery(value);
    setOffset(0);
  }, []);

  const onSortChange = useCallback((value: SortOption) => {
    setSortOption(value);
    setOffset(0);
  }, []);

  const isLoading = dataSource === "loading";
  const isLive = dataSource === "live";
  const isMock = dataSource === "mock";
  const total = page?.total ?? 0;
  const programs = page?.programs ?? [];
  const registryIsEmpty = (page?.stats.totalPrograms ?? 0) === 0;
  const firstRow = total === 0 ? 0 : offset + 1;
  const lastRow = Math.min(offset + pageSize, total);
  const isSearchPending = searchQuery !== deferredSearch;

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Page Header */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl sm:text-2xl md:text-3xl font-bold text-foreground text-balance">
            Registry explorer
          </h1>
          {(isLive || isMock) && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] sm:text-xs font-medium ${
                isLive
                  ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30"
                  : "bg-amber-500/15 text-amber-900 dark:text-amber-300 border-amber-500/30"
              }`}
              aria-label={isLive ? "Devnet live data" : "Mock demo data"}
            >
              <span className={`size-1.5 rounded-full ${isLive ? "bg-emerald-400" : "bg-amber-300"}`} aria-hidden="true" />
              {isLive ? "Devnet Live" : "Demo Data"}
            </span>
          )}
        </div>
        <p className="text-muted-foreground text-xs sm:text-sm">
          Browse programs registered from the VS Code extension on Solana devnet.
        </p>
      </div>

      {/* Demo data: only when the RPC is unreachable, and the banner says so */}
      {isMock && (
        <div
          role="status"
          aria-label="Demo mode banner"
          className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs sm:text-sm text-amber-950 dark:text-amber-100"
        >
          <div className="flex items-center gap-2">
            <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-900 dark:text-amber-300">
              Demo Data Mode
            </span>
            <span>
              {errorCode ? `${REGISTRY_ERROR_TEXT[errorCode]}. ` : ""}Showing sample registry entries, not real on-chain data.
            </span>
          </div>
          <button
            type="button"
            onClick={retry}
            className="text-xs font-medium text-amber-900 dark:text-amber-300 underline underline-offset-2 hover:opacity-80 transition-colors"
          >
            Retry live fetch
          </button>
        </div>
      )}

      {/* Decode/IDL errors: no demo data, say exactly what happened */}
      {dataSource === "error" && errorCode && (
        <ErrorState
          message={`${REGISTRY_ERROR_TEXT[errorCode]}. The registry returned data this explorer cannot read.`}
          onRetry={retry}
        />
      )}

      {/* Some accounts could not be decoded: show the good rows and say how many were skipped */}
      {isLive && page && page.skipped > 0 && (
        <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs sm:text-sm text-foreground">
          {page.skipped === 1 ? "1 entry could not be read" : `${page.skipped} entries could not be read`} (not shown).
        </div>
      )}

      {/* Stats Bar */}
      {isLoading ? (
        <SkeletonStats />
      ) : page ? (
        <StatsBar
          totalPrograms={page.stats.totalPrograms}
          totalDeployments={page.stats.totalDeployments}
          totalInstructions={page.stats.totalInstructions}
        />
      ) : null}

      {/* Empty registry (live, nothing registered yet) */}
      {isLive && registryIsEmpty && <EmptyNoPrograms />}

      {(isLive || isMock) && !registryIsEmpty && (
        <>
          <SearchControls
            searchQuery={searchQuery}
            onSearchChange={onSearchChange}
            sortOption={sortOption}
            onSortChange={onSortChange}
            resultCount={total}
          />

          {programs.length > 0 ? (
            <div className={`transition-opacity duration-200 ${isSearchPending ? "opacity-60" : "opacity-100"}`}>
              <ProgramTable programs={programs} />
            </div>
          ) : (
            <EmptyNoResults onClearSearch={() => onSearchChange("")} />
          )}

          {/* Pagination */}
          <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-3 text-xs text-text-muted">
            <p aria-live="polite">
              Showing {firstRow}–{lastRow} of {total}
            </p>
            <div className="flex items-center gap-2">
              <label htmlFor="page-size" className="sr-only sm:not-sr-only">
                Rows per page
              </label>
              <select
                id="page-size"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setOffset(0);
                }}
                className="h-11 sm:h-9 rounded-md border border-border bg-surface px-2 text-xs text-foreground"
              >
                {PAGE_SIZES.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
              <button
                type="button"
                aria-label="Previous page"
                onClick={() => setOffset((o) => Math.max(0, o - pageSize))}
                disabled={offset === 0}
                className="inline-flex size-11 sm:size-9 items-center justify-center rounded-md border border-border bg-surface text-foreground disabled:opacity-40"
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Next page"
                onClick={() => setOffset((o) => o + pageSize)}
                disabled={offset + pageSize >= total}
                className="inline-flex size-11 sm:size-9 items-center justify-center rounded-md border border-border bg-surface text-foreground disabled:opacity-40"
              >
                <ChevronRight className="size-4" aria-hidden="true" />
              </button>
            </div>
          </nav>
        </>
      )}

      {/* Loading State */}
      {isLoading && (
        <>
          <div className="space-y-2">
            <div className="h-9 sm:h-11 w-full rounded-md animate-shimmer" />
            <div className="h-4 w-16 rounded animate-shimmer" />
          </div>
          <SkeletonGrid />
        </>
      )}
    </div>
  );
}
