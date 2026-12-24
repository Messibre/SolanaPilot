import "server-only";
import { db } from "@/lib/db";
import { filterByAuthorities } from "./index";
import { loadRegistry, type RegistryLoad } from "./load";

/** Solana addresses linked to this user. Resolved on the server from the session's user id only. */
export async function linkedWallets(userId: string): Promise<string[]> {
  const rows = await db.identity.findMany({
    where: { userId, provider: "solana" },
    select: { providerAccountId: true },
  });
  return rows.map((r) => r.providerAccountId);
}

/** The registry with only the programs that one of the user's linked wallets registered. */
export async function programsForUser(userId: string): Promise<{ wallets: string[]; registry: RegistryLoad }> {
  const [wallets, registry] = await Promise.all([linkedWallets(userId), loadRegistry()]);
  return { wallets, registry: registry.ok ? { ...registry, entries: filterByAuthorities(registry.entries, wallets) } : registry };
}
