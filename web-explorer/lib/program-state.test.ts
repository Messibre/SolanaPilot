import { afterEach, describe, expect, it, vi } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";
import { InMemoryRateLimiter } from "./http";
import { createProgramStateReader, parseProgramState, programDataAddress, type AccountHeadsSource } from "./program-state";

const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const WALLET = Keypair.generate().publicKey;

const id = (): string => Keypair.generate().publicKey.toBase58();
const account = (data: Uint8Array, owner = LOADER, executable = true) => ({ owner, executable, data });
const program = (programId = Keypair.generate().publicKey) =>
  account(Buffer.concat([Buffer.from([2, 0, 0, 0]), programDataAddress(programId).toBuffer()]));
const programData = (authority: PublicKey | null) =>
  account(Buffer.concat([Buffer.from([3, 0, 0, 0]), Buffer.alloc(8, 1), Buffer.from([authority ? 1 : 0]), authority?.toBuffer() ?? Buffer.alloc(32)]), LOADER, false);

afterEach(() => vi.restoreAllMocks());

describe("what the network says about a program", () => {
  it("names the address that can change it", () => {
    expect(parseProgramState(program(), programData(WALLET))).toEqual({ kind: "deployed", control: { kind: "address", address: WALLET.toBase58() } });
  });

  it("says when nobody can change it", () => {
    expect(parseProgramState(program(), programData(null))).toEqual({ kind: "deployed", control: { kind: "nobody" } });
    expect(parseProgramState(program(), programData(PublicKey.default))).toEqual({ kind: "deployed", control: { kind: "nobody" } });
    const old = account(new Uint8Array(45), new PublicKey("BPFLoader2111111111111111111111111111111111"));
    expect(parseProgramState(old, null)).toEqual({ kind: "deployed", control: { kind: "nobody" } });
  });

  it("does not call other things a program", () => {
    expect(parseProgramState(null, null)).toEqual({ kind: "missing" });
    expect(parseProgramState(account(new Uint8Array(0), PublicKey.default, false), null)).toEqual({ kind: "not_a_program" });
    const buffer = account(Buffer.from([1, 0, 0, 0, 0]), LOADER, false);
    expect(parseProgramState(buffer, null)).toEqual({ kind: "not_a_program" });
  });

  it("tells a closed program from one that runs", () => {
    expect(parseProgramState(program(), null)).toEqual({ kind: "closed" });
  });

  it("says unknown for a loader it does not know and for cut data", () => {
    const other = account(new Uint8Array(45), new PublicKey("LoaderV411111111111111111111111111111111111"));
    expect(parseProgramState(other, null)).toEqual({ kind: "deployed", control: { kind: "unknown" } });
    const cut = account(programData(WALLET).data.subarray(0, 20), LOADER, false);
    expect(parseProgramState(program(), cut)).toEqual({ kind: "deployed", control: { kind: "unknown" } });
  });
});

describe("the shared reading", () => {
  function setup(options: { max?: number; maxPrograms?: number } = {}) {
    const state = { calls: [] as string[], bytes: 0, isDown: false, t: 0 };
    const source: AccountHeadsSource = {
      async getMultipleAccountsInfo(keys, config) {
        state.calls.push(keys[0].toBase58());
        state.bytes = config.dataSlice.length;
        await new Promise((resolve) => setTimeout(resolve, 1));
        if (state.isDown) throw new Error("down");
        return [program(keys[0]), programData(WALLET)];
      },
    };
    const limiter = new InMemoryRateLimiter({ windowMs: 60_000, max: options.max ?? 1000, now: () => state.t });
    const read = createProgramStateReader({ source, limiter, cacheMs: 30_000, maxPrograms: options.maxPrograms, now: () => state.t });
    return { read, state };
  }

  it("asks the network once for many visitors, again when the answer is old, and never for the code", async () => {
    const { read, state } = setup();
    const a = id();
    const all = await Promise.all(Array.from({ length: 100 }, () => read(a)));
    expect(all[99]).toEqual({ state: { kind: "deployed", control: { kind: "address", address: WALLET.toBase58() } }, readAt: new Date(0).toISOString() });
    expect(state.calls).toEqual([a]);
    expect(state.bytes).toBe(45);
    state.t = 30_000;
    await read(a);
    expect(state.calls).toHaveLength(2);
  });

  it("says unknown while the network is down, does not ask for every visitor, and recovers", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { read, state } = setup();
    const a = id();
    state.isDown = true;
    expect(await read(a)).toEqual({ state: { kind: "unknown" } });
    expect(await read(a)).toEqual({ state: { kind: "unknown" } });
    expect(state.calls).toHaveLength(1);
    state.isDown = false;
    state.t = 10_000;
    expect((await read(a)).state.kind).toBe("deployed");
  });

  it("keeps a limited number of answers and drops the one not used for longest", async () => {
    const { read, state } = setup({ maxPrograms: 2 });
    const [a, b, c] = [id(), id(), id()];
    for (const x of [a, b, a, c]) await read(x);
    await read(a);
    expect(state.calls).toEqual([a, b, c]);
    await read(b);
    expect(state.calls).toEqual([a, b, c, b]);
  });

  it("stops asking when too many different programs are opened", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { read, state } = setup({ max: 3 });
    const results = [];
    for (let i = 0; i < 6; i++) results.push((await read(id())).state.kind);
    expect(results).toEqual(["deployed", "deployed", "deployed", "unknown", "unknown", "unknown"]);
    expect(state.calls).toHaveLength(3);
  });
});
