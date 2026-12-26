import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Signed, short-lived "link intent" (F-13). Before starting GitHub OAuth from Profile, the server sets
 * this as an httpOnly cookie; the Auth.js signIn callback reads it and attaches the GitHub identity
 * to that (current) user instead of creating a new one.
 */
export const LINK_INTENT_COOKIE = "sp_link_intent";
export const LINK_INTENT_TTL_SECONDS = 10 * 60;

function b64url(buf: Buffer): string {
  return buf.toString("base64url");
}

function sign(payload: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(`link-intent:${payload}`).digest();
}

export function createLinkIntent(userId: string, secret: string, nowMs = Date.now()): string {
  const payload = b64url(
    Buffer.from(
      JSON.stringify({ uid: userId, exp: Math.floor(nowMs / 1000) + LINK_INTENT_TTL_SECONDS, n: b64url(randomBytes(8)) }),
    ),
  );
  return `${payload}.${b64url(sign(payload, secret))}`;
}

/** Returns the user id the intent was issued for, or null if missing, forged or expired. */
export function verifyLinkIntent(token: string | undefined, secret: string, nowMs = Date.now()): string | null {
  if (!token || !secret) return null;
  const [payload, mac] = token.split(".");
  if (!payload || !mac) return null;
  // Compared as text: decoding would ignore the spare bits of the last character.
  const expected = Buffer.from(b64url(sign(payload, secret)));
  const given = Buffer.from(mac);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { uid?: unknown; exp?: unknown };
    if (typeof data.uid !== "string" || typeof data.exp !== "number") return null;
    if (data.exp * 1000 <= nowMs) return null;
    return data.uid;
  } catch {
    return null;
  }
}
