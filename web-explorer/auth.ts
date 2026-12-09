import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";
import Credentials from "next-auth/providers/credentials";
import { db } from "@/lib/db";
import { authConfig } from "./auth.config";
import { cookies } from "next/headers";
import { prismaAccountLinkDb, resolveGitHubSignIn } from "@/lib/accounts";
import { LINK_INTENT_COOKIE, verifyLinkIntent } from "@/lib/accounts/link-intent";
import { verifySiwsMessage, defaultNonceStore } from "@/lib/siws";
import { siwsExpectations } from "@/lib/env";

export interface AuthDatabase {
  findIdentity(
    provider: string,
    providerAccountId: string
  ): Promise<{ userId: string; provider: string; providerAccountId: string } | null>;
  createUser(): Promise<{ id: string }>;
  createIdentity(data: {
    provider: string;
    providerAccountId: string;
    userId: string;
  }): Promise<{ id: string; userId: string; provider: string; providerAccountId: string }>;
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

  async createUser(): Promise<{ id: string }> {
    const user = await db.user.create({
      data: {},
    });
    return { id: user.id };
  },

  async createIdentity(data: {
    provider: string;
    providerAccountId: string;
    userId: string;
  }) {
    const record = await db.identity.create({
      data: {
        provider: data.provider,
        providerAccountId: data.providerAccountId,
        userId: data.userId,
      },
    });
    return {
      id: record.id,
      userId: record.userId,
      provider: record.provider,
      providerAccountId: record.providerAccountId,
    };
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

  const newUser = await database.createUser();
  await database.createIdentity({
    provider: params.provider,
    providerAccountId: params.providerAccountId,
    userId: newUser.id,
  });

  return {
    userId: newUser.id,
    isNew: true,
  };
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

        const message = String(credentials.message);
        const signature = String(credentials.signature);

        // Expected domain/URI come from the configured AUTH_URL, never from request headers (F-08).
        const expected = siwsExpectations();

        const verification = await verifySiwsMessage({
          message,
          signature,
          expectedDomain: expected.domain,
          expectedUri: expected.uri,
          nonceStore: defaultNonceStore,
        });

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
        const jar = await cookies();
        const intentUserId = verifyLinkIntent(jar.get(LINK_INTENT_COOKIE)?.value, process.env.AUTH_SECRET ?? "");
        jar.delete(LINK_INTENT_COOKIE);
        try {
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

    /**
     * Provider names are loaded at sign-in and on an explicit session update only (F-21),
     * not on every session read.
     */
    async jwt({ token, user, trigger }) {
      if (user?.id) {
        token.sub = user.id;
        token.name = user.name ?? token.name;
      }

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
});
