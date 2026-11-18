"use client";

import {
  useState,
  useDeferredValue,
  useMemo,
  useEffect,
  useCallback,
} from "react";
import { StatsBar } from "./stats-bar";
import { SearchControls, type SortOption } from "./search-controls";
import { ProgramTable } from "./program-table";
import { SkeletonGrid, SkeletonStats } from "./skeleton-cards";
import { EmptyNoPrograms, EmptyNoResults } from "./empty-states";
import { ErrorState } from "./error-state";
import { MOCK_PROGRAMS, getRegistryStats, type Program } from "@/lib/mock-data";
import { fetchRegistryEntries, RegistryError, type RegistryErrorCode } from "@/lib/solana";

type DataSource = "mock" | "live" | "loading" | "error";

const ERROR_TEXT: Record<RegistryErrorCode, string> = {
  rpc_unreachable: "RPC unreachable",
  idl_mismatch: "Registry IDL mismatch",
  decode_failed: "Registry data could not be decoded",
};

export function RegistryExplorer() {
  const [programs, setPrograms] = useState<Program[]>([]);
  const [dataSource, setDataSource] = useState<DataSource>("loading");
  const [errorCode, setErrorCode] = useState<RegistryErrorCode | null>(null);
  const [skipped, setSkipped] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOption, setSortOption] = useState<SortOption>("recent");

  const deferredSearchQuery = useDeferredValue(searchQuery);

  const loadPrograms = useCallback(async () => {
    setDataSource("loading");
    setErrorCode(null);
    setSkipped(0);

    try {
      const result = await fetchRegistryEntries({ bypassCache: true });
      setPrograms(result.entries);
      setSkipped(result.skipped);
      setDataSource("live");
    } catch (err) {
      const code: RegistryErrorCode = err instanceof RegistryError ? err.code : "decode_failed";
      setErrorCode(code);
      // Demo data is only acceptable when the chain cannot be reached at all.
      // Decode/IDL errors mean real data exists but is unreadable: show the error, not fake rows.
      if (code === "rpc_unreachable") {
        setPrograms(MOCK_PROGRAMS);
        setDataSource("mock");
      } else {
        setPrograms([]);
        setDataSource("error");
      }
    }
  }, []);

  useEffect(() => {
    void loadPrograms();
  }, [loadPrograms]);

  const filteredPrograms = useMemo(() => {
    let result = [...programs];

    if (deferredSearchQuery.trim()) {
      const query = deferredSearchQuery.toLowerCase().trim();
      const safeQuery = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      result = result.filter(
        (p) =>
          p.programName.toLowerCase().includes(safeQuery) ||
          p.description.toLowerCase().includes(safeQuery) ||
          p.programId.toLowerCase().includes(safeQuery) ||
          p.creator.toLowerCase().includes(safeQuery),
      );
    }

    switch (sortOption) {
      case "recent":
        result.sort(
          (a, b) =>
            new Date(b.registeredAt).getTime() -
            new Date(a.registeredAt).getTime(),
        );
        break;
      case "deployments":
        result.sort((a, b) => b.deploymentCount - a.deploymentCount);
        break;
      case "name":
        result.sort((a, b) => a.programName.localeCompare(b.programName));
        break;
    }

    return result;
  }, [programs, deferredSearchQuery, sortOption]);

  const stats = useMemo(() => getRegistryStats(programs), [programs]);

  const isSearchPending = searchQuery !== deferredSearchQuery;

  const handleClearSearch = useCallback(() => {
    setSearchQuery("");
  }, []);

  const isLoading = dataSource === "loading";
  const isLive = dataSource === "live";
  const hasPrograms = programs.length > 0;

  const sourcePillClasses = isLive
    ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
    : "bg-amber-500/15 text-amber-300 border-amber-500/30";
  const sourceDotClasses = isLive ? "bg-emerald-400" : "bg-amber-300";

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Page Header */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl sm:text-2xl md:text-3xl font-bold text-foreground text-balance">
            Registry explorer
          </h1>
          {!isLoading && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] sm:text-xs font-medium ${sourcePillClasses}`}
              aria-label={isLive ? "Devnet live data" : "Mock demo data"}
            >
              <span
                className={`size-1.5 rounded-full ${sourceDotClasses}`}
                aria-hidden="true"
              />
              {isLive ? "Devnet Live" : "Demo Data"}
            </span>
          )}
        </div>
        <p className="text-muted-foreground text-xs sm:text-sm">
          Browse programs registered from the VS Code extension on Solana
          devnet.
        </p>
      </div>

      {/* Explicit Demo Data Mode Banner */}
      {dataSource === "mock" && (
        <div
          role="status"
          aria-label="Demo mode banner"
          className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs sm:text-sm text-amber-200"
        >
          <div className="flex items-center gap-2">
            <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
              Demo Data Mode
            </span>
            <span>
              {errorCode ? `${ERROR_TEXT[errorCode]}. ` : ""}Showing sample registry entries, not real on-chain data.
            </span>
          </div>
          <button
            type="button"
            onClick={() => void loadPrograms()}
            className="text-xs font-medium text-amber-300 underline underline-offset-2 hover:text-amber-100 transition-colors"
          >
            Retry live fetch
          </button>
        </div>
      )}

      {/* Decode/IDL errors: no demo data, say exactly what happened */}
      {dataSource === "error" && errorCode && (
        <ErrorState message={`${ERROR_TEXT[errorCode]}. The registry returned data this explorer cannot read.`} onRetry={() => void loadPrograms()} />
      )}

      {/* Some accounts could not be decoded: show the good rows and say how many were skipped */}
      {isLive && skipped > 0 && (
        <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs sm:text-sm text-foreground">
          {skipped === 1 ? "1 entry could not be read" : `${skipped} entries could not be read`} (not shown).
        </div>
      )}

      {/* Stats Bar */}
      {isLoading ? (
        <SkeletonStats />
      ) : dataSource === "error" ? null : (
        <StatsBar
          totalPrograms={stats.totalPrograms}
          totalDeployments={stats.totalDeployments}
          totalInstructions={stats.totalInstructions}
        />
      )}

      {/* Empty State (no programs at all) */}
      {isLive && !hasPrograms && <EmptyNoPrograms />}

      {/* Data state - Show search and programs */}
      {!isLoading && dataSource !== "error" && hasPrograms && (
        <>
          {/* Search Controls */}
          <SearchControls
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            sortOption={sortOption}
            onSortChange={setSortOption}
            resultCount={filteredPrograms.length}
          />

          {/* Programs Dense Table */}
          {filteredPrograms.length > 0 ? (
            <div className={`transition-opacity duration-200 ${isSearchPending ? "opacity-60" : "opacity-100"}`}>
              <ProgramTable programs={filteredPrograms} />
            </div>
          ) : (
            <EmptyNoResults onClearSearch={handleClearSearch} />
          )}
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
