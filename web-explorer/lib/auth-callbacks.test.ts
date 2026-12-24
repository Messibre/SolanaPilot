import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextAuthConfig } from "next-auth";
import { createLinkIntent, LINK_INTENT_COOKIE } from "./accounts/link-intent";

/** The real callbacks from auth.ts. Only the cookie jar, the database and the session reader are fakes. */
const fake = vi.hoisted(() => ({
  config: undefined as unknown,
  sessionUser: null as string | null,
  jar: new Map<string, string>(),
  identities: [] as Array<{ id: string; userId: string; provider: string; providerAccountId: string }>,
  dbDown: false,
}));

vi.mock("next-auth", () => ({
  default: (config: unknown) => {
    fake.config = config;
    return { handlers: {}, signIn: vi.fn(), signOut: vi.fn(), auth: async () => (fake.sessionUser ? { user: { id: fake.sessionUser } } : null) };
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (fake.jar.has(name) ? { value: fake.jar.get(name) } : undefined),
    delete: (name: string) => fake.jar.delete(name),
  }),
}));
vi.mock("@/lib/db", () => {
  type Key = { provider: string; providerAccountId: string };
  const find = (k: Key) => fake.identities.find((i) => i.provider === k.provider && i.providerAccountId === k.providerAccountId) ?? null;
  const add = (userId: string, k: Key) => {
    const row = { id: `identity-${fake.identities.length + 1}`, userId, ...k };
    fake.identities.push(row);
    return row;
  };
  return {
    db: {
      user: { create: async ({ data }: { data: { identities: { create: Key } } }) => ({ id: add("user-new", data.identities.create).userId }) },
      identity: {
        findUnique: async ({ where }: { where: { provider_providerAccountId: Key } }) => find(where.provider_providerAccountId),
        findMany: async ({ where }: { where: { userId: string } }) => fake.identities.filter((i) => i.userId === where.userId),
        create: async ({ data }: { data: Key & { userId: string } }) => add(data.userId, data),
        count: async ({ where }: { where: { id: string; userId: string } }) => {
          if (fake.dbDown) throw new Error("down");
          return fake.identities.filter((i) => i.id === where.id && i.userId === where.userId).length;
        },
      },
    },
  };
});

const SECRET = "unit-test-secret-0123456789abcdef0123456789";
let config: Required<Pick<NextAuthConfig, "callbacks" | "events">>;

beforeEach(async () => {
  vi.stubEnv("AUTH_SECRET", SECRET);
  fake.sessionUser = null;
  fake.dbDown = false;
  fake.jar.clear();
  fake.identities = [{ id: "identity-1", userId: "user-A", provider: "solana", providerAccountId: "WalletA" }];
  await import("../auth");
  config = fake.config as typeof config;
});

async function signInWithGitHub(accountId: string) {
  const user = { id: "from-github", name: "Somebody" };
  const account = { provider: "github", providerAccountId: accountId, type: "oauth" };
  const result = await config.callbacks.signIn?.({ user, account } as never);
  return { result, user, account };
}
const ownerOf = (accountId: string) => fake.identities.find((i) => i.providerAccountId === accountId)?.userId;

describe("linking GitHub", () => {
  beforeEach(() => fake.jar.set(LINK_INTENT_COOKIE, createLinkIntent("user-A", SECRET)));

  it("attaches GitHub to the person who started it and is still signed in", async () => {
    fake.sessionUser = "user-A";
    expect((await signInWithGitHub("gh-A")).result).toBe(true);
    expect(ownerOf("gh-A")).toBe("user-A");
  });

  it("A starts linking and leaves, then B signs in with GitHub: B gets their own account", async () => {
    const { result, user } = await signInWithGitHub("gh-B");
    expect(result).toBe(true);
    expect(user.id).toBe("user-new");
    expect(ownerOf("gh-B")).toBe("user-new");
  });

  it("does not count when somebody else is signed in now", async () => {
    fake.sessionUser = "user-C";
    await signInWithGitHub("gh-C");
    expect(ownerOf("gh-C")).not.toBe("user-A");
  });

  it("counts once, and signing out removes it", async () => {
    await signInWithGitHub("gh-B");
    expect(fake.jar.has(LINK_INTENT_COOKIE)).toBe(false);
    fake.jar.set(LINK_INTENT_COOKIE, "x");
    await config.events.signOut?.({} as never);
    expect(fake.jar.has(LINK_INTENT_COOKIE)).toBe(false);
  });
});

describe("a session", () => {
  const read = (token: object) => config.callbacks.jwt?.({ token, trigger: undefined } as never);
  const signedIn = () =>
    config.callbacks.jwt?.({ token: {}, user: { id: "user-A", name: "WalletA" }, account: { provider: "solana" }, trigger: "signIn" } as never);

  it("ends when the sign-in method it was started with is unlinked", async () => {
    const token = (await signedIn()) as object;
    expect(await read(token)).toMatchObject({ sub: "user-A" });
    fake.identities = [{ id: "identity-2", userId: "user-A", provider: "github", providerAccountId: "gh-A" }];
    expect(await read(token)).toBeNull();
  });

  it("does not come back when the wallet is linked again, also not to another account", async () => {
    const token = (await signedIn()) as object;
    fake.identities = [{ id: "identity-3", userId: "user-B", provider: "solana", providerAccountId: "WalletA" }];
    expect(await read(token)).toBeNull();
  });

  it("from before this check is not accepted", async () => {
    expect(await read({ sub: "user-A" })).toBeNull();
  });

  it("survives a short database outage", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const token = (await signedIn()) as object;
    fake.dbDown = true;
    expect(await read(token)).toMatchObject({ sub: "user-A" });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
