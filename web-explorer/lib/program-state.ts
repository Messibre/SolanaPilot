import "server-only";
import { PublicKey } from "@solana/web3.js";
import { InMemoryRateLimiter, type RateLimiter } from "./http";
import type { ProgramState, StateReading } from "./registry/facts";
import { cacheTtlMs, rpcConnection } from "./rpc";
import { shareLoad } from "./shared-load";

/**
 * What the network says about a registered program: is it there, and who can change it.
 * It is read for programs in the registry only, and visitors share one reading.
 */

const UPGRADEABLE_LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
/** Programs of these loaders can never change. */
const FINAL_LOADERS: readonly string[] = [
  "BPFLoader2111111111111111111111111111111111",
  "BPFLoader1111111111111111111111111111111111",
  "NativeLoader1111111111111111111111111111111",
];
/** Tag, slot and the optional address that may change the program. The code after it can be 10 MB, so it is not asked for. */
const HEAD_BYTES = 45;
const PROGRAM_TAG = 2;
const PROGRAM_DATA_TAG = 3;

interface AccountHead {
  owner: PublicKey;
  executable: boolean;
  data: Uint8Array;
}

/** The part of the RPC that is needed; lets tests use recorded answers. */
export interface AccountHeadsSource {
  getMultipleAccountsInfo(
    keys: PublicKey[],
    config: { commitment: "confirmed"; dataSlice: { offset: number; length: number } },
  ): Promise<ReadonlyArray<AccountHead | null>>;
}

export function programDataAddress(programId: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([programId.toBuffer()], UPGRADEABLE_LOADER)[0];
}

const tagOf = (data: Uint8Array): number => (data.length < 4 ? -1 : new DataView(data.buffer, data.byteOffset).getUint32(0, true));

/** Reads the layouts of the loader: Program { 2, address of ProgramData }, ProgramData { 3, slot, option of an address }. */
export function parseProgramState(program: AccountHead | null, programData: AccountHead | null): ProgramState {
  if (!program) return { kind: "missing" };
  if (!program.owner.equals(UPGRADEABLE_LOADER)) {
    if (!program.executable) return { kind: "not_a_program" };
    return { kind: "deployed", control: FINAL_LOADERS.includes(program.owner.toBase58()) ? { kind: "nobody" } : { kind: "unknown" } };
  }
  if (tagOf(program.data) !== PROGRAM_TAG) return { kind: "not_a_program" };
  if (!programData || tagOf(programData.data) !== PROGRAM_DATA_TAG) return { kind: "closed" };
  if (programData.data[12] === 0) return { kind: "deployed", control: { kind: "nobody" } };
  if (programData.data.length < HEAD_BYTES) return { kind: "deployed", control: { kind: "unknown" } };
  const address = new PublicKey(programData.data.subarray(13, HEAD_BYTES));
  // A test validator writes the empty address for "none". No key can sign for it.
  if (address.equals(PublicKey.default)) return { kind: "deployed", control: { kind: "nobody" } };
  return { kind: "deployed", control: { kind: "address", address: address.toBase58() } };
}

async function fetchState(source: AccountHeadsSource, id: string): Promise<ProgramState> {
  const programId = new PublicKey(id);
  const [program, programData] = await source.getMultipleAccountsInfo([programId, programDataAddress(programId)], {
    commitment: "confirmed",
    dataSlice: { offset: 0, length: HEAD_BYTES },
  });
  return parseProgramState(program ?? null, programData ?? null);
}

const UNKNOWN: StateReading = { state: { kind: "unknown" } };

/**
 * Makes the shared reader. One program is asked for once per `cacheMs`, at most `maxPrograms` answers are
 * kept, and `limiter` caps all questions together, so no number of visitors can keep the RPC busy.
 */
export function createProgramStateReader(options: {
  source: AccountHeadsSource;
  limiter: RateLimiter;
  cacheMs: number;
  maxPrograms?: number;
  now?: () => number;
}): (programId: string) => Promise<StateReading> {
  const { source, limiter, cacheMs, maxPrograms = 500, now = Date.now } = options;
  const readers = new Map<string, () => Promise<StateReading>>();

  async function read(id: string): Promise<StateReading> {
    if (!(await limiter.check("all")).isAllowed) throw new Error("too many reads");
    return { state: await fetchState(source, id), readAt: new Date(now()).toISOString() };
  }

  return (id) => {
    const reader = readers.get(id) ?? shareLoad(() => read(id), { okMs: cacheMs, errorMs: Math.min(cacheMs, 10_000), now });
    readers.delete(id); // set again, so the first key is always the one that was not used for longest
    readers.set(id, reader);
    const [oldest] = readers.keys();
    if (readers.size > maxPrograms && oldest !== undefined) readers.delete(oldest);
    return reader().catch((): StateReading => {
      console.warn("[program] the program account could not be read, the page says unknown");
      return UNKNOWN;
    });
  };
}

let defaultReader: ReturnType<typeof createProgramStateReader> | undefined;

/**
 * The state of a program of the registry. Call it only with an ID that is in the registry. A program
 * changes rarely and the page shows the time, so an answer is kept ten times longer than the registry.
 */
export function readProgramState(programId: string): Promise<StateReading> {
  defaultReader ??= createProgramStateReader({
    source: rpcConnection(),
    limiter: new InMemoryRateLimiter({ windowMs: 60_000, max: 120, maxKeys: 1 }),
    cacheMs: cacheTtlMs() * 10,
  });
  return defaultReader(programId);
}
