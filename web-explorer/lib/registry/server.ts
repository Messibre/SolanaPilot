import "server-only";
import { db } from "@/lib/db";
import { readRegistry, RegistryError } from "@/lib/solana";
import { filterByAuthorities, type ProgramRecord, type RegistryErrorCode, type RegistrySnapshot } from "./index";

export type RegistryLoad =
  | { ok: true; programs: ProgramRecord[]; skipped: number; readAt?: string; isStale: boolean }
  | { ok: false; code: RegistryErrorCode };

async function loadRegistry(): Promise<({ ok: true } & RegistrySnapshot) | { ok: false; code: RegistryErrorCode }> {
  try {
    return { ok: true, ...(await readRegistry()) };
  } catch (err) {
    const code = err instanceof RegistryError ? err.code : "decode_failed";
    console.warn(`[registry] server page load failed: ${code}`);
    return { ok: false, code };
  }
}

/** Solana addresses linked to this user. Resolved on the server from the session's user id only. */
export async function linkedWallets(userId: string): Promise<string[]> {
  const rows = await db.identity.findMany({
    where: { userId, provider: "solana" },
    select: { providerAccountId: true },
  });
  return rows.map((r) => r.providerAccountId);
}

/** Programs registered by one of the user's linked wallets. */
export async function programsForUser(userId: string): Promise<RegistryLoad & { wallets: string[] }> {
  const wallets = await linkedWallets(userId);
  if (wallets.length === 0) return { ok: true, programs: [], skipped: 0, isStale: false, wallets };
  const reg = await loadRegistry();
  if (!reg.ok) return { ...reg, wallets };
  return { ok: true, programs: filterByAuthorities(reg.entries, wallets), skipped: reg.skipped, readAt: reg.readAt, isStale: reg.isStale, wallets };
}

/** Whole registry for the activity feed. */
export async function registryForActivity(): Promise<RegistryLoad> {
  const reg = await loadRegistry();
  return reg.ok ? { ok: true, programs: reg.entries, skipped: reg.skipped, readAt: reg.readAt, isStale: reg.isStale } : reg;
}
