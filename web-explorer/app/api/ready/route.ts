import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { checkSetup } from "@/lib/env";
import { readRegistry } from "@/lib/solana";
import { shareLoad } from "@/lib/shared-load";

export const dynamic = "force-dynamic";

const DB_TIMEOUT_MS = 2500;

/** Queries a real table (not `SELECT 1`), so a database without migrations is not ready (F-06). */
async function databaseWorks(): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), DB_TIMEOUT_MS);
  });
  try {
    await Promise.race([db.user.findFirst({ select: { id: true } }), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** The reasons go to the server log only. The answer is shared, so visitors cannot cause load here. */
const isReady = shareLoad(
  async () => {
    const setup = checkSetup();
    const missing = !process.env.DATABASE_URL || !process.env.AUTH_SECRET;
    const [database, registry] = await Promise.allSettled([databaseWorks(), readRegistry()]);
    const problems = [
      ...setup.errors,
      ...(missing ? ["DATABASE_URL or AUTH_SECRET is not set."] : []),
      ...(database.status === "rejected" ? ["The database does not answer or has no tables (run npm run db:deploy)."] : []),
      ...(registry.status === "rejected" ? ["The registry cannot be read from the Solana RPC."] : []),
    ];
    if (problems.length > 0) console.warn(`[ready] not ready: ${problems.join(" ")}`);
    return problems.length === 0;
  },
  { okMs: 10_000, errorMs: 10_000 },
);

/** GET /api/ready: 200 when the site can serve everything, otherwise 503. Public, so it says no more. */
export async function GET(): Promise<Response> {
  const ready = await isReady();
  return NextResponse.json(
    { status: ready ? "ready" : "not_ready" },
    { status: ready ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
