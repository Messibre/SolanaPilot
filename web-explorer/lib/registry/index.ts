import bs58 from "bs58";
import type { Program } from "@/lib/mock-data";

/**
 * Client-safe registry helpers (no RPC, no Anchor, no database).
 * Server-side reads live in `lib/solana.ts` (server-only); the browser talks to `/api/programs`.
 */

/** A decoded registry entry, as returned by `/api/programs`. */
export type ProgramRecord = Program;

export type RegistryErrorCode = "rpc_unreachable" | "idl_mismatch" | "decode_failed";

export const REGISTRY_ERROR_TEXT: Record<RegistryErrorCode, string> = {
  rpc_unreachable: "RPC unreachable",
  idl_mismatch: "Registry IDL mismatch",
  decode_failed: "Registry data could not be decoded",
};

export function isRegistryErrorCode(value: unknown): value is RegistryErrorCode {
  return value === "rpc_unreachable" || value === "idl_mismatch" || value === "decode_failed";
}

export type SortOption = "recent" | "deployments" | "name";
export const SORT_OPTIONS: readonly SortOption[] = ["recent", "deployments", "name"];
export const PAGE_SIZES = [10, 20, 50] as const;

export interface RegistryStats {
  totalPrograms: number;
  totalDeployments: number;
  totalInstructions: number;
}

/** Successful `/api/programs` response body. */
export interface ProgramsResponse {
  programs: ProgramRecord[];
  total: number;
  offset: number;
  pageSize: number;
  /** Accounts that could not be decoded (whole registry, not just this page). */
  skipped: number;
  stats: RegistryStats;
}

/** Error `/api/programs` response body. */
export interface ProgramsErrorResponse {
  error: { code: RegistryErrorCode | "bad_request"; message: string };
}

export interface TtlCacheOptions {
  ttlMs: number;
  now?: () => number;
}

/**
 * Generic in-memory TTL cache supporting fake clock injection.
 * This is the ONE registry cache (used by `lib/solana.ts`); it is per server instance.
 */
export class TtlCache<K, V> {
  private store = new Map<K, { value: V; expiresAt: number }>();
  private readonly ttlMs: number;
  private readonly now: () => number;

  constructor(options: TtlCacheOptions) {
    this.ttlMs = options.ttlMs;
    this.now = options.now ?? (() => Date.now());
  }

  get(key: K): V | null {
    const item = this.store.get(key);
    if (!item) return null;

    if (this.now() >= item.expiresAt) {
      this.store.delete(key);
      return null;
    }

    return item.value;
  }

  set(key: K, value: V): void {
    this.store.set(key, {
      value,
      expiresAt: this.now() + this.ttlMs,
    });
  }

  clear(): void {
    this.store.clear();
  }
}

export interface ProgramsQueryParams {
  pageSize: number;
  offset: number;
  authority?: string;
  search?: string;
  sort: SortOption;
}

export type ParseQueryResult =
  | { ok: true; data: ProgramsQueryParams }
  | { ok: false; error: string };

function isValidSolanaPublicKey(address: string): boolean {
  try {
    const decoded = bs58.decode(address);
    return decoded.length === 32;
  } catch {
    return false;
  }
}

/**
 * Parses and strictly clamps query parameters for program listing:
 * - pageSize: clamped to [1, 50] (default 20)
 * - offset: clamped to [0, Infinity] (default 0)
 * - authority: validated as 32-byte base58 public key
 * - sort: one of SORT_OPTIONS (default "recent")
 */
export function parseProgramsQuery(raw: Record<string, string | undefined>): ParseQueryResult {
  let pageSize = 20;
  if (raw.pageSize !== undefined) {
    const parsed = parseInt(raw.pageSize, 10);
    if (!isNaN(parsed)) {
      pageSize = Math.min(50, Math.max(1, parsed));
    }
  }

  let offset = 0;
  if (raw.offset !== undefined) {
    const parsed = parseInt(raw.offset, 10);
    if (!isNaN(parsed)) {
      offset = Math.max(0, parsed);
    }
  }

  let authority: string | undefined;
  if (raw.authority && raw.authority.trim().length > 0) {
    const trimmed = raw.authority.trim();
    if (!isValidSolanaPublicKey(trimmed)) {
      return {
        ok: false,
        error: "Invalid authority public key: must be a valid 32-byte base58 string.",
      };
    }
    authority = trimmed;
  }

  const search = raw.search && raw.search.trim().length > 0 ? raw.search.trim().slice(0, 100) : undefined;
  const sort: SortOption = SORT_OPTIONS.includes(raw.sort as SortOption) ? (raw.sort as SortOption) : "recent";

  return { ok: true, data: { pageSize, offset, authority, search, sort } };
}

/**
 * Filters programs by authority (creator) and an optional case-insensitive search string.
 */
export function filterPrograms(
  programs: ProgramRecord[],
  filter: { authority?: string; search?: string },
): ProgramRecord[] {
  const q = filter.search?.toLowerCase();
  return programs.filter((program) => {
    if (filter.authority && program.creator !== filter.authority) {
      return false;
    }
    if (q) {
      return (
        program.programName.toLowerCase().includes(q) ||
        program.description.toLowerCase().includes(q) ||
        program.programId.toLowerCase().includes(q) ||
        program.creator.toLowerCase().includes(q)
      );
    }
    return true;
  });
}

/** Programs whose authority (creator) is one of the given wallets. */
export function filterByAuthorities(programs: ProgramRecord[], wallets: readonly string[]): ProgramRecord[] {
  const set = new Set(wallets);
  return programs.filter((p) => set.has(p.creator));
}

export interface ActivityItem {
  program: ProgramRecord;
  kind: "registered" | "updated";
  at: string;
}

/**
 * Recent registrations and updates, newest first, derived from registry entries' last-updated time
 * (the registry keeps no event log, so this is a snapshot, not a live stream).
 */
export function recentActivity(programs: ProgramRecord[], limit = 50): ActivityItem[] {
  return [...programs]
    .sort((a, b) => new Date(b.lastDeployed).getTime() - new Date(a.lastDeployed).getTime())
    .slice(0, limit)
    .map((program) => ({
      program,
      kind: new Date(program.lastDeployed).getTime() > new Date(program.registeredAt).getTime() ? "updated" : "registered",
      at: program.lastDeployed,
    }));
}

export function sortPrograms(programs: ProgramRecord[], sort: SortOption): ProgramRecord[] {
  const out = [...programs];
  switch (sort) {
    case "recent":
      out.sort((a, b) => new Date(b.registeredAt).getTime() - new Date(a.registeredAt).getTime());
      break;
    case "deployments":
      out.sort((a, b) => b.deploymentCount - a.deploymentCount);
      break;
    case "name":
      out.sort((a, b) => a.programName.localeCompare(b.programName));
      break;
  }
  return out;
}

export function computeStats(programs: ProgramRecord[]): RegistryStats {
  return {
    totalPrograms: programs.length,
    totalDeployments: programs.reduce((sum, p) => sum + p.deploymentCount, 0),
    totalInstructions: programs.reduce((sum, p) => sum + p.instructionCount, 0),
  };
}

/** Filter → sort → paginate. Shared by the API route and the client's demo-data mode. */
export function queryPrograms(
  all: ProgramRecord[],
  params: ProgramsQueryParams,
  skipped = 0,
): ProgramsResponse {
  const filtered = sortPrograms(filterPrograms(all, params), params.sort);
  return {
    programs: filtered.slice(params.offset, params.offset + params.pageSize),
    total: filtered.length,
    offset: params.offset,
    pageSize: params.pageSize,
    skipped,
    stats: computeStats(all),
  };
}
