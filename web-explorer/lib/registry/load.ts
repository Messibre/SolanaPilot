import "server-only";
import { cache } from "react";
import { readRegistry, RegistryError } from "@/lib/solana";
import type { RegistryErrorCode, RegistrySnapshot } from "./index";

export type RegistryLoad = ({ ok: true } & RegistrySnapshot) | { ok: false; code: RegistryErrorCode };

/** The registry for a page. Never throws, and one request reads it at most once. */
export const loadRegistry = cache(async (): Promise<RegistryLoad> => {
  try {
    return { ok: true, ...(await readRegistry()) };
  } catch (err) {
    const code = err instanceof RegistryError ? err.code : "decode_failed";
    console.warn(`[registry] server page load failed: ${code}`);
    return { ok: false, code };
  }
});
