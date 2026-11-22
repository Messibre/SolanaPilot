import { NextResponse } from "next/server";
import { fetchRegistryEntries, RegistryError } from "@/lib/solana";
import {
  parseProgramsQuery,
  queryPrograms,
  REGISTRY_ERROR_TEXT,
  type ProgramsErrorResponse,
  type ProgramsResponse,
} from "@/lib/registry";

/**
 * GET /api/programs — the only path from the browser to registry data (F-04).
 * Query: pageSize (1-50), offset, search, sort (recent|deployments|name), authority (base58).
 * Errors carry a typed code so the UI can say exactly what happened.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = parseProgramsQuery({
    pageSize: url.searchParams.get("pageSize") ?? undefined,
    offset: url.searchParams.get("offset") ?? undefined,
    authority: url.searchParams.get("authority") ?? undefined,
    search: url.searchParams.get("search") ?? undefined,
    sort: url.searchParams.get("sort") ?? undefined,
  });

  if (!parsed.ok) {
    return NextResponse.json<ProgramsErrorResponse>(
      { error: { code: "bad_request", message: parsed.error } },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const registry = await fetchRegistryEntries();
    return NextResponse.json<ProgramsResponse>(queryPrograms(registry.entries, parsed.data, registry.skipped), {
      // Browsers must not reuse this response: Chrome applies stale-while-revalidate to its own cache
      // when there is no max-age, which showed stale registry data after a reload. CDNs (Vercel honours
      // CDN-Cache-Control) may still cache briefly; the server also caches for REGISTRY_CACHE_TTL_MS.
      headers: {
        "Cache-Control": "no-store",
        "CDN-Cache-Control": "public, s-maxage=15, stale-while-revalidate=45",
      },
    });
  } catch (err) {
    const code = err instanceof RegistryError ? err.code : "decode_failed";
    // Visible in the server log with a distinct reason (Agent.md 18.5); no raw driver/RPC text to clients.
    console.warn(`[registry] /api/programs failed: ${code}`);
    return NextResponse.json<ProgramsErrorResponse>(
      { error: { code, message: REGISTRY_ERROR_TEXT[code] } },
      { status: code === "rpc_unreachable" ? 503 : 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
