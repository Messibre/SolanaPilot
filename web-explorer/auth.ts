import NextAuth, { type Session } from "next-auth";
import GitHub from "next-auth/providers/github";
import Credentials from "next-auth/providers/credentials";
import { db } from "@/lib/db";
import { authConfig } from "./auth.config";
import { cookies } from "next/headers";
import { prismaAccountLinkDb, resolveGitHubSignIn } from "@/lib/accounts";
import { LINK_INTENT_COOKIE, verifyLinkIntent } from "@/lib/accounts/link-intent";
import { SIGN_IN_STATEMENT } from "@/lib/siws/format";
import { verifyBrowserSignature } from "@/lib/siws/browser";
import { Prisma } from "@prisma/client";

export interface AuthDatabase {
  findIdentity(
    provider: string,
    providerAccountId: string
  ): Promise<{ userId: string; provider: string; providerAccountId: string } | null>;
  /** Creates both in one step, or returns null when the identity was created by someone else meanwhile. */
  createUserWithIdentity(data: { provider: string; providerAccountId: string }): Promise<{ userId: string } | null>;
  getUserIdentities(userId: string): Promise<Array<{ provider: string }>>;
}

export const prismaAuthDb: AuthDatabase = {
  async findIdentity(provider: string, providerAccountId: string) {
    const record = await db.identity.findUnique({
      where: {
        provider_providerAccountId: {
          provider,
          providerAccountId,
        },
      },
    });
    return record
      ? {
          userId: record.userId,
          provider: record.provider,
          providerAccountId: record.providerAccountId,
        }
      : null;
  },

  async createUserWithIdentity(data) {
    try {
      const user = await db.user.create({ data: { identities: { create: data } } });
      return { userId: user.id };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return null;
      throw err;
    }
  },

  async getUserIdentities(userId: string) {
    const list = await db.identity.findMany({
      where: { userId },
      select: { provider: true },
    });
    return list;
  },
};

/**
 * Upserts User and Identity records for an authenticated provider account.
 * Reuses existing User if Identity already exists; otherwise creates a new User and links the Identity.
 */
export async function upsertUserAndIdentity(
  database: AuthDatabase,
  params: { provider: string; providerAccountId: string }
): Promise<{ userId: string; isNew: boolean }> {
  const existing = await database.findIdentity(params.provider, params.providerAccountId);
  if (existing) {
    return {
      userId: existing.userId,
      isNew: false,
    };
  }

  const created = await database.createUserWithIdentity(params);
  if (created) return { userId: created.userId, isNew: true };

  // Two first sign-ins at the same time: the other one won, so use its account.
  const winner = await database.findIdentity(params.provider, params.providerAccountId);
  if (!winner) throw new Error("The identity could not be created.");
  return { userId: winner.userId, isNew: false };
}

/**
 * Retrieves the names of all providers linked to a user.
 */
export async function getUserProviderNames(
  database: AuthDatabase,
  userId: string
): Promise<string[]> {
  const identities = await database.getUserIdentities(userId);
  return identities.map((i) => i.provider);
}

/**
 * Shapes the session object to carry only the user's ID and linked provider names.
 */
export function shapeAuthSession(params: {
  userId: string;
  providers: string[];
  expires: string;
}) {
  return {
    expires: params.expires,
    userId: params.userId,
    providers: params.providers,
    user: {
      id: params.userId,
      providers: params.providers,
    },
  };
}

/**
 * The user a link intent counts for. An intent only counts while the person who started it is still
 * signed in, so it can never attach somebody else's GitHub account to theirs.
 */
async function linkingUser(): Promise<string | null> {
  const jar = await cookies();
  const intentUserId = verifyLinkIntent(jar.get(LINK_INTENT_COOKIE)?.value, process.env.AUTH_SECRET ?? "");
  jar.delete(LINK_INTENT_COOKIE);
  if (!intentUserId) return null;
  const session: Session | null = await auth();
  return session?.user?.id === intentUserId ? intentUserId : null;
}

/** The identity row a new session is based on. When it is unlinked, the session ends. */
async function identityIdOf(provider: string, providerAccountId: string): Promise<string | null> {
  const row = await db.identity.findUnique({
    where: { provider_providerAccountId: { provider, providerAccountId } },
    select: { id: true },
  });
  return row?.id ?? null;
}

async function sessionStillValid(userId: unknown, identityId: unknown): Promise<boolean> {
  if (typeof userId !== "string" || typeof identityId !== "string") return false;
  try {
    return (await db.identity.count({ where: { id: identityId, userId } })) === 1;
  } catch {
    // Everything a session protects is in this same database, so nothing is reachable without it.
    console.warn("[auth] could not check the session against the database");
    return true;
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    GitHub({
      clientId: process.env.AUTH_GITHUB_ID,
      clientSecret: process.env.AUTH_GITHUB_SECRET,
    }),
    Credentials({
      id: "solana",
      name: "Solana",
      credentials: {
        message: { label: "Message", type: "text" },
        signature: { label: "Signature", type: "text" },
      },
      async authorize(credentials) {
        if (!credentials?.message || !credentials?.signature) {
          return null;
        }

        const verification = await verifyBrowserSignature(
          String(credentials.message),
          String(credentials.signature),
          SIGN_IN_STATEMENT,
        );

        if (!verification.ok) {
          return null;
        }

        try {
          const result = await upsertUserAndIdentity(prismaAuthDb, {
            provider: "solana",
            providerAccountId: verification.data.address,
          });

          return {
            id: result.userId,
            name: verification.data.address,
          };
        } catch {
          return null;
        }
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
    async signIn({ user, account }) {
      // Credentials provider authorize already handled validation and user upsert
      if (account?.provider === "solana") {
        return !!user?.id;
      }

      if (!account?.provider || !account.providerAccountId) {
        return false;
      }

      if (account.provider === "github") {
        // F-13: a signed link intent (set from Profile) attaches GitHub to the CURRENT user.
        try {
          const intentUserId = await linkingUser();
          const resolved = await resolveGitHubSignIn(prismaAccountLinkDb, {
            providerAccountId: account.providerAccountId,
            intentUserId,
          });
          if (!resolved.ok) return "/profile?link_error=github_in_use";
          if (resolved.userId) {
            user.id = resolved.userId;
            return true;
          }
        } catch {
          console.warn("[auth] GitHub sign-in could not be resolved against the database");
          return false;
        }
      }

      try {
        const result = await upsertUserAndIdentity(prismaAuthDb, {
          provider: account.provider,
          providerAccountId: account.providerAccountId,
        });
        user.id = result.userId;
        return true;
      } catch {
        return false;
      }
    },

    /** Runs whenever a session is read. Returning null ends the session. */
    async jwt({ token, user, account, trigger }) {
      if (user?.id && account) {
        const accountId = account.provider === "solana" ? user.name : account.providerAccountId;
        token.sub = user.id;
        token.name = user.name ?? token.name;
        token.identityId = accountId ? await identityIdOf(account.provider, accountId) : null;
      } else if (!(await sessionStillValid(token.sub, token.identityId))) {
        return null;
      }

      // Provider names are loaded at sign-in and on an explicit session update only (F-21).
      if (token.sub && (user?.id || trigger === "update")) {
        try {
          token.providers = await getUserProviderNames(prismaAuthDb, token.sub);
        } catch {
          console.warn("[auth] could not load linked providers; session keeps the previous list");
          token.providers = token.providers ?? [];
        }
      }

      return token;
    },
  },
  events: {
    async signOut() {
      (await cookies()).delete(LINK_INTENT_COOKIE);
    },
  },
});
