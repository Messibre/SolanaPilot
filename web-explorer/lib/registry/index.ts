import bs58 from "bs58";

/**
 * Client-safe registry helpers (no RPC, no Anchor, no database).
 * Server-side reads live in `lib/solana.ts` (server-only); the browser talks to `/api/programs`.
 */

/**
 * A decoded registry entry, as returned by `/api/programs`. Name, description, version, instruction
 * and deployment counts are what the person who registered the program wrote. The network checks none of them.
 */
export interface ProgramRecord {
  programId: string;
  programName: string;
  description: string;
  instructionCount: number;
  deploymentCount: number;
  /** The wallet that registered the program. */
  creator: string;
  registeredAt: string;
  version: string;
  registryPda: string;
  lastDeployed: string;
}

export type RegistryErrorCode = "rpc_unreachable" | "wrong_network" | "idl_mismatch" | "decode_failed";

export const REGISTRY_ERROR_TEXT: Record<RegistryErrorCode, string> = {
  rpc_unreachable: "The Solana network does not answer",
  wrong_network: "The explorer is connected to the wrong Solana network",
  idl_mismatch: "This site does not understand the registry program",
  decode_failed: "The registry could not be read",
};

export function isRegistryErrorCode(value: unknown): value is RegistryErrorCode {
  return typeof value === "string" && Object.hasOwn(REGISTRY_ERROR_TEXT, value);
}

export type SortOption = "recent" | "deployments" | "name";
export const SORT_OPTIONS: readonly SortOption[] = ["recent", "deployments", "name"];

export interface RegistryStats {
  totalPrograms: number;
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
  /** When the registry was read from the network. */
  readAt: string;
  /** true = the network does not answer now, and this is the last good read. */
  isStale: boolean;
}

/** Error `/api/programs` response body. */
export interface ProgramsErrorResponse {
  error: { code: RegistryErrorCode | "bad_request"; message: string };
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

/** True for the text of a 32-byte address. Checked before anything is looked up. */
export function isValidSolanaPublicKey(address: string): boolean {
  if (address.length > 44) return false; // decoding is quadratic, so never start on longer input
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

/** One read of the whole registry. */
export interface RegistrySnapshot {
  entries: ProgramRecord[];
  skipped: number;
  readAt: string;
  isStale: boolean;
}

/** Names come from strangers and can be empty after cleaning. */
export function displayName(program: Pick<ProgramRecord, "programName">): string {
  return program.programName || "Program without a name";
}

/** Filter → sort → paginate. */
export function queryPrograms(registry: RegistrySnapshot, params: ProgramsQueryParams): ProgramsResponse {
  const filtered = sortPrograms(filterPrograms(registry.entries, params), params.sort);
  return {
    programs: filtered.slice(params.offset, params.offset + params.pageSize),
    total: filtered.length,
    offset: params.offset,
    pageSize: params.pageSize,
    skipped: registry.skipped,
    stats: { totalPrograms: registry.entries.length },
    readAt: registry.readAt,
    isStale: registry.isStale,
  };
}
