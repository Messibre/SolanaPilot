import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

export interface IdentityRecord {
  id: string;
  provider: string;
  providerAccountId: string;
  userId: string;
}

/** Thrown by `createIdentity` when (provider, providerAccountId) already exists. */
export class IdentityConflictError extends Error {
  constructor() {
    super("Identity already exists");
    this.name = "IdentityConflictError";
  }
}

export type DeleteOutcome = "deleted" | "last" | "not_found" | "busy";

export interface AccountLinkDatabase {
  findIdentity(provider: string, providerAccountId: string): Promise<IdentityRecord | null>;
  findUserIdentities(userId: string): Promise<IdentityRecord[]>;
  /** Creates the identity; throws IdentityConflictError on a unique violation (race-safe). */
  createIdentity(data: { provider: string; providerAccountId: string; userId: string }): Promise<IdentityRecord>;
  /**
   * Atomically deletes one identity of the user unless it is the user's last one (F-12).
   * Implementations must make "count, then delete" a single serialized step.
   */
  deleteIdentityUnlessLast(userId: string, provider: string, providerAccountId: string): Promise<DeleteOutcome>;
}

const toRecord = (r: IdentityRecord): IdentityRecord => ({
  id: r.id,
  provider: r.provider,
  providerAccountId: r.providerAccountId,
  userId: r.userId,
});

export const prismaAccountLinkDb: AccountLinkDatabase = {
  async findIdentity(provider, providerAccountId) {
    const record = await db.identity.findUnique({
      where: { provider_providerAccountId: { provider, providerAccountId } },
    });
    return record ? toRecord(record) : null;
  },

  async findUserIdentities(userId) {
    const list = await db.identity.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
    return list.map(toRecord);
  },

  async createIdentity(data) {
    try {
      return toRecord(await db.identity.create({ data }));
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        throw new IdentityConflictError();
      }
      throw err;
    }
  },

  async deleteIdentityUnlessLast(userId, provider, providerAccountId) {
    try {
      return await db.$transaction(async (tx) => {
      // Row locks on ALL of the user's identities: a concurrent unlink waits here until we commit,
      // then sees the post-delete count. Two concurrent unlinks can no longer both pass the check.
      const rows = await tx.$queryRaw<Array<{ id: string; provider: string; providerAccountId: string }>>`
        SELECT "id", "provider", "providerAccountId" FROM "identities" WHERE "userId" = ${userId} FOR UPDATE`;
      const target = rows.find((r) => r.provider === provider && r.providerAccountId === providerAccountId);
      if (!target) return "not_found";
      if (rows.length <= 1) return "last";
      await tx.identity.delete({ where: { id: target.id } });
      return "deleted" as const;
      },
      // Prisma's defaults (2 s to start, 5 s to run) are too short when a concurrent unlink holds the
      // row locks on a remote database; that surfaced as an unhandled 500 (P2028).
      { maxWait: 10_000, timeout: 15_000 },
      );
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2028") {
        console.warn("[accounts] unlink transaction could not start in time: answering busy");
        return "busy";
      }
      throw err;
    }
  },
};

export type LinkResult =
  | { ok: true; message?: string }
  | { ok: false; code: "conflict" | "last_identity" | "not_found" | "busy"; error: string };

const CONFLICT: LinkResult = {
  ok: false,
  code: "conflict",
  error: "This identity is already linked to another account. Unlink it there first.",
};

/** Links a new identity to a user account. Refuses (409) if another user owns it. */
export async function linkIdentity(
  database: AccountLinkDatabase,
  params: { userId: string; provider: string; providerAccountId: string },
): Promise<LinkResult> {
  const existing = await database.findIdentity(params.provider, params.providerAccountId);
  if (existing) {
    return existing.userId === params.userId
      ? { ok: true, message: "Identity is already linked to your account." }
      : CONFLICT;
  }
  try {
    await database.createIdentity(params);
  } catch (err) {
    if (err instanceof IdentityConflictError) {
      // Lost a race with another link of the same identity: same answer as the up-front check.
      const now = await database.findIdentity(params.provider, params.providerAccountId);
      return now?.userId === params.userId ? { ok: true } : CONFLICT;
    }
    throw err;
  }
  return { ok: true };
}

/** Unlinks an identity unless it is the user's only sign-in method (atomic, F-12). */
export async function unlinkIdentity(
  database: AccountLinkDatabase,
  params: { userId: string; provider: string; providerAccountId: string },
): Promise<LinkResult> {
  const outcome = await database.deleteIdentityUnlessLast(params.userId, params.provider, params.providerAccountId);
  if (outcome === "deleted") return { ok: true };
  if (outcome === "busy") {
    return { ok: false, code: "busy", error: "Your account is busy with another change. Please try again." };
  }
  if (outcome === "last") {
    return {
      ok: false,
      code: "last_identity",
      error: "You can't unlink your only sign-in method. Link another one first.",
    };
  }
  return { ok: false, code: "not_found", error: "Identity not found on this account." };
}

/** Retrieves all linked identities for a user account. */
export async function getUserIdentities(database: AccountLinkDatabase, userId: string): Promise<IdentityRecord[]> {
  return database.findUserIdentities(userId);
}

/**
 * Decides which user a GitHub sign-in belongs to (F-13).
 * - With a valid link intent: attach the GitHub identity to the intent's (current) user, or refuse
 *   if that GitHub account already belongs to someone else.
 * - Without one: existing identity -> its user; otherwise a new user is created by the caller.
 */
export async function resolveGitHubSignIn(
  database: AccountLinkDatabase,
  params: { providerAccountId: string; intentUserId: string | null },
): Promise<{ ok: true; userId: string | null } | { ok: false; code: "conflict" }> {
  const existing = await database.findIdentity("github", params.providerAccountId);
  if (!params.intentUserId) return { ok: true, userId: existing?.userId ?? null };

  if (existing && existing.userId !== params.intentUserId) return { ok: false, code: "conflict" };
  if (!existing) {
    const linked = await linkIdentity(database, {
      userId: params.intentUserId,
      provider: "github",
      providerAccountId: params.providerAccountId,
    });
    if (!linked.ok) return { ok: false, code: "conflict" };
  }
  return { ok: true, userId: params.intentUserId };
}
