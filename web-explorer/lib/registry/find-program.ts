import "server-only";
import { isValidSolanaPublicKey, type ProgramRecord, type RegistryErrorCode } from "./index";
import { loadRegistry } from "./load";

export type FoundProgram =
  | { kind: "found"; program: ProgramRecord; readAt: string; isStale: boolean }
  /** The registry was read, and it has no such entry. */
  | { kind: "not_found" }
  /** Nobody can say whether there is one. */
  | { kind: "unreadable"; code: RegistryErrorCode };

/** Looks up a program of the registry. A text that is no address never reaches the network. */
export async function findProgram(programId: string): Promise<FoundProgram> {
  if (!isValidSolanaPublicKey(programId)) return { kind: "not_found" };
  const registry = await loadRegistry();
  if (!registry.ok) return { kind: "unreadable", code: registry.code };
  const program = registry.entries.find((entry) => entry.programId === programId);
  return program ? { kind: "found", program, readAt: registry.readAt, isStale: registry.isStale } : { kind: "not_found" };
}
