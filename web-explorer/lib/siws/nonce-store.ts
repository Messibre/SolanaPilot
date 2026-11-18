import "server-only";
import crypto from "crypto";
import { db } from "@/lib/db";

export interface NonceStore {
  createNonce(ttlMs?: number): Promise<{ nonce: string; expiresAt: Date }>;
  consumeNonce(
    nonce: string,
    now?: Date
  ): Promise<"ok" | "not_found" | "already_used" | "expired">;
}

/**
 * In-memory atomic NonceStore implementation for tests and offline dev.
 */
export class InMemoryNonceStore implements NonceStore {
  private nonces = new Map<
    string,
    { expiresAt: Date; usedAt: Date | null }
  >();
  private lock = Promise.resolve();

  async createNonce(ttlMs = 5 * 60 * 1000): Promise<{ nonce: string; expiresAt: Date }> {
    const nonce = crypto.randomBytes(16).toString("hex");
    const expiresAt = new Date(Date.now() + ttlMs);
    this.nonces.set(nonce, { expiresAt, usedAt: null });
    return { nonce, expiresAt };
  }

  async consumeNonce(
    nonce: string,
    now = new Date()
  ): Promise<"ok" | "not_found" | "already_used" | "expired"> {
    // Atomic synchronization to guarantee single-winner on concurrent use
    return new Promise((resolve) => {
      this.lock = this.lock.then(async () => {
        const record = this.nonces.get(nonce);
        if (!record) {
          resolve("not_found");
          return;
        }
        if (record.usedAt !== null) {
          resolve("already_used");
          return;
        }
        if (record.expiresAt.getTime() <= now.getTime()) {
          resolve("expired");
          return;
        }

        // Atomically mark used
        record.usedAt = now;
        resolve("ok");
      });
    });
  }
}

/**
 * Production NonceStore using Prisma and atomic PostgreSQL UPDATE query.
 */
export class PrismaNonceStore implements NonceStore {
  async createNonce(ttlMs = 5 * 60 * 1000): Promise<{ nonce: string; expiresAt: Date }> {
    const nonce = crypto.randomBytes(16).toString("hex");
    const expiresAt = new Date(Date.now() + ttlMs);

    await db.walletNonce.create({
      data: {
        nonce,
        expiresAt,
      },
    });

    return { nonce, expiresAt };
  }

  async consumeNonce(
    nonce: string,
    now = new Date()
  ): Promise<"ok" | "not_found" | "already_used" | "expired"> {
    // Check if nonce exists first
    const record = await db.walletNonce.findUnique({
      where: { nonce },
    });

    if (!record) {
      return "not_found";
    }

    if (record.usedAt !== null) {
      return "already_used";
    }

    if (record.expiresAt.getTime() <= now.getTime()) {
      return "expired";
    }

    // Atomic update where usedAt is null and expiresAt > now
    const updated = await db.walletNonce.updateMany({
      where: {
        nonce,
        usedAt: null,
        expiresAt: {
          gt: now,
        },
      },
      data: {
        usedAt: now,
      },
    });

    if (updated.count === 1) {
      return "ok";
    }

    return "already_used";
  }
}

export const defaultNonceStore = new PrismaNonceStore();
