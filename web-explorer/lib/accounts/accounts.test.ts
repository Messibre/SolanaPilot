import { describe, it, expect, beforeEach } from "vitest";
import {
  linkIdentity,
  unlinkIdentity,
  getUserIdentities,
  resolveGitHubSignIn,
  IdentityConflictError,
  type AccountLinkDatabase,
} from "./index";
import { createLinkIntent, verifyLinkIntent } from "./link-intent";

class FakeAccountLinkDb implements AccountLinkDatabase {
  users: Array<{ id: string }> = [];
  identities: Array<{
    id: string;
    provider: string;
    providerAccountId: string;
    userId: string;
  }> = [];

  private idCounter = 1;

  async findIdentity(provider: string, providerAccountId: string) {
    const found = this.identities.find(
      (i) => i.provider === provider && i.providerAccountId === providerAccountId
    );
    return found ? { ...found } : null;
  }

  async findUserIdentities(userId: string) {
    return this.identities
      .filter((i) => i.userId === userId)
      .map((i) => ({ ...i }));
  }

  async createIdentity(data: {
    provider: string;
    providerAccountId: string;
    userId: string;
  }) {
    if (this.identities.some((i) => i.provider === data.provider && i.providerAccountId === data.providerAccountId)) {
      throw new IdentityConflictError();
    }
    const record = {
      id: `id_${this.idCounter++}`,
      provider: data.provider,
      providerAccountId: data.providerAccountId,
      userId: data.userId,
    };
    this.identities.push(record);
    return { ...record };
  }

  async deleteIdentityUnlessLast(userId: string, provider: string, providerAccountId: string) {
    const mine = this.identities.filter((i) => i.userId === userId);
    const idx = this.identities.findIndex(
      (i) => i.userId === userId && i.provider === provider && i.providerAccountId === providerAccountId,
    );
    if (idx === -1) return "not_found" as const;
    if (mine.length <= 1) return "last" as const;
    this.identities.splice(idx, 1);
    return "deleted" as const;
  }
}

describe("Account Linking & Unlinking (T-066)", () => {
  let fakeDb: FakeAccountLinkDb;
  const userA = "usr_alice";
  const userB = "usr_bob";

  beforeEach(async () => {
    fakeDb = new FakeAccountLinkDb();
    fakeDb.users.push({ id: userA }, { id: userB });

    // Initial state: Alice has GitHub, Bob has Solana
    await fakeDb.createIdentity({
      provider: "github",
      providerAccountId: "gh_alice_123",
      userId: userA,
    });

    await fakeDb.createIdentity({
      provider: "solana",
      providerAccountId: "sol_bob_456",
      userId: userB,
    });
  });

  it("1. allows signed-in user to link a second provider", async () => {
    const result = await linkIdentity(fakeDb, {
      userId: userA,
      provider: "solana",
      providerAccountId: "sol_alice_789",
    });

    expect(result.ok).toBe(true);
    const identities = await getUserIdentities(fakeDb, userA);
    expect(identities).toHaveLength(2);
    expect(identities.map((i) => i.provider)).toEqual(["github", "solana"]);
  });

  it("2. refuses linking identity already linked to another user with clear error", async () => {
    // Alice attempts to link Bob's Solana wallet
    const result = await linkIdentity(fakeDb, {
      userId: userA,
      provider: "solana",
      providerAccountId: "sol_bob_456",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/already linked to another account/i);
    }

    // Alice's identities remain unchanged
    const identities = await getUserIdentities(fakeDb, userA);
    expect(identities).toHaveLength(1);
  });

  it("3. handles idempotent linking if identity is already linked to same user", async () => {
    const result = await linkIdentity(fakeDb, {
      userId: userA,
      provider: "github",
      providerAccountId: "gh_alice_123",
    });

    expect(result.ok).toBe(true);
    const identities = await getUserIdentities(fakeDb, userA);
    expect(identities).toHaveLength(1);
  });

  it("4. refuses unlinking if it would leave zero identities", async () => {
    // Alice currently has only 1 identity (github)
    const result = await unlinkIdentity(fakeDb, {
      userId: userA,
      provider: "github",
      providerAccountId: "gh_alice_123",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/can't unlink your only sign-in method/i);
      expect(result.code).toBe("last_identity");
    }

    // Identity was not removed
    const identities = await getUserIdentities(fakeDb, userA);
    expect(identities).toHaveLength(1);
  });

  it("5. successfully unlinks an identity when user has multiple identities", async () => {
    // First link Solana to Alice
    await linkIdentity(fakeDb, {
      userId: userA,
      provider: "solana",
      providerAccountId: "sol_alice_789",
    });

    const before = await getUserIdentities(fakeDb, userA);
    expect(before).toHaveLength(2);

    // Now unlink GitHub
    const result = await unlinkIdentity(fakeDb, {
      userId: userA,
      provider: "github",
      providerAccountId: "gh_alice_123",
    });

    expect(result.ok).toBe(true);
    const after = await getUserIdentities(fakeDb, userA);
    expect(after).toHaveLength(1);
    expect(after[0].provider).toBe("solana");
  });

  it("6. refuses unlinking an identity not belonging to user", async () => {
    // Alice has 2 identities
    await linkIdentity(fakeDb, {
      userId: userA,
      provider: "solana",
      providerAccountId: "sol_alice_789",
    });

    const result = await unlinkIdentity(fakeDb, {
      userId: userA,
      provider: "solana",
      providerAccountId: "sol_bob_456",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/identity not found/i);
    }
  });
});

describe("GitHub linking and link intents (T-089, F-13)", () => {
  const SECRET = "test-secret-0123456789abcdef0123456789";

  it("link intent round-trips and rejects forged or expired tokens", () => {
    const now = 1_000_000_000_000;
    const token = createLinkIntent("user_1", SECRET, now);
    expect(verifyLinkIntent(token, SECRET, now + 1000)).toBe("user_1");
    expect(verifyLinkIntent(token, "other-secret-0123456789abcdef012345", now)).toBeNull();
    for (const last of "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_".replace(token.slice(-1), "")) {
      expect(verifyLinkIntent(token.slice(0, -1) + last, SECRET, now)).toBeNull();
    }
    expect(verifyLinkIntent(token, SECRET, now + 11 * 60 * 1000)).toBeNull();
    expect(verifyLinkIntent(undefined, SECRET, now)).toBeNull();
  });

  it("with an intent, a fake GitHub profile attaches to the CURRENT user (no new user)", async () => {
    const db = new FakeAccountLinkDb();
    await db.createIdentity({ provider: "solana", providerAccountId: "wallet_A", userId: "user_wallet_first" });
    const res = await resolveGitHubSignIn(db, { providerAccountId: "gh_42", intentUserId: "user_wallet_first" });
    expect(res).toEqual({ ok: true, userId: "user_wallet_first" });
    expect((await db.findIdentity("github", "gh_42"))?.userId).toBe("user_wallet_first");
    expect(new Set(db.identities.map((i) => i.userId)).size).toBe(1);
  });

  it("refuses to link a GitHub account that belongs to another user", async () => {
    const db = new FakeAccountLinkDb();
    await db.createIdentity({ provider: "github", providerAccountId: "gh_42", userId: "someone_else" });
    const res = await resolveGitHubSignIn(db, { providerAccountId: "gh_42", intentUserId: "user_wallet_first" });
    expect(res).toEqual({ ok: false, code: "conflict" });
    expect((await db.findIdentity("github", "gh_42"))?.userId).toBe("someone_else");
  });

  it("without an intent, sign-in resolves to the existing owner or asks for a new user", async () => {
    const db = new FakeAccountLinkDb();
    expect(await resolveGitHubSignIn(db, { providerAccountId: "gh_new", intentUserId: null })).toEqual({ ok: true, userId: null });
    await db.createIdentity({ provider: "github", providerAccountId: "gh_old", userId: "u_old" });
    expect(await resolveGitHubSignIn(db, { providerAccountId: "gh_old", intentUserId: null })).toEqual({ ok: true, userId: "u_old" });
  });

  it("link returns conflict when another user owns the identity", async () => {
    const db = new FakeAccountLinkDb();
    await db.createIdentity({ provider: "solana", providerAccountId: "wallet_B", userId: "user_B" });
    const res = await linkIdentity(db, { userId: "user_A", provider: "solana", providerAccountId: "wallet_B" });
    expect(res).toMatchObject({ ok: false, code: "conflict" });
  });
});
