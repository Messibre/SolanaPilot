import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { MissingKeyError } from "../ai/createClient";
import { AuthError, ProviderError } from "../core/errors";
import { PUBLIC_GENESIS } from "../deploy/target";
import { ToolNotFoundError } from "../exec/resolveExecutable";
import { answers, FakeWorld, LIB, OTHER_WALLET, ScriptedClient, tempFolder, WALLET, writeProject } from "../test-support/fakeRun";
import type { ApprovalKind, RegistryService } from "./host";

const compilerError = (code: string) => ({ exitCode: 1, stderr: `error[${code}]: broken\n  --> ${LIB}:2:1\n` });
const HIGH = { severity: "high", location: "withdraw", issue: "Anyone can withdraw", suggestion: "Check the signer" };

describe("a whole run", () => {
  it("goes from an idea to a deployed program, asking before every step that matters", async () => {
    const world = new FakeWorld();
    const summary = await world.run();
    expect(summary).toMatchObject({ outcome: "done", programName: "my_vault", deployed: { cluster: "devnet", signature: "sig" } });
    expect(world.kinds()).toEqual(["write", "runCode", "tests", "deploy"]);
    expect(summary.programId).toBe(summary.deployed?.programId);
  });

  it("shows the steps in the order they happen", async () => {
    const world = new FakeWorld();
    await world.run();
    const done = world.events.flatMap((e) => (e.type === "step" && e.status === "done" ? [e.step] : []));
    expect(done).toEqual(["plan", "files", "build", "tests", "review", "deploy"]);
  });

  it("builds with anchor build, not only cargo check", async () => {
    const world = new FakeWorld();
    await world.run();
    expect(world.ran("anchor", "build")).toHaveLength(1);
  });

  it("gives code, Anchor.toml and keypair the same address", async () => {
    const world = new FakeWorld();
    const { programId } = await world.run();
    expect(world.read(LIB)).toContain(`declare_id!("${programId}")`);
    expect(world.read("Anchor.toml")).toContain(`my_vault = "${programId}"`);
  });
});

describe("nothing happens without a yes", () => {
  it.each<[ApprovalKind, (world: FakeWorld) => void]>([
    ["write", (w) => expect(fs.readdirSync(w.root)).toEqual([])],
    ["runCode", (w) => expect(w.ran("anchor")).toEqual([])],
    ["tests", (w) => expect(w.has("tests/my_vault.ts")).toBe(false)],
    ["deploy", (w) => expect(w.ran("solana", "program")).toEqual([])],
  ])("no to %s", async (kind, check) => {
    const world = new FakeWorld();
    const summary = await world.run({}, (request) => request.kind !== kind);
    check(world);
    expect(summary.outcome).toBe(kind === "write" || kind === "runCode" ? "cancelled" : "done");
  });

  it("does not write a fix the user refused", async () => {
    const world = new FakeWorld({ builds: [compilerError("E1")] });
    const summary = await world.run({}, (request) => request.kind !== "fix");
    expect(summary.outcome).toBe("cancelled");
    expect(world.read(LIB)).toContain("// OLD");
  });

  it("does not overwrite a file that changed while the preview was open", async () => {
    const world = new FakeWorld();
    const summary = await world.run({}, (request) => {
      if (request.kind === "write") writeProject(world.root, { "Anchor.toml": "mine" });
      return true;
    });
    expect(summary.outcome).toBe("failed");
    expect(world.read("Anchor.toml")).toBe("mine");
    expect(world.has(LIB)).toBe(false);
  });
});

describe("network and wallet", () => {
  it("ignores a mainnet Anchor.toml and CLI config and names cluster and wallet in the command", async () => {
    const world = new FakeWorld();
    writeProject(world.root, { "Anchor.toml": '[provider]\ncluster = "mainnet"\nwallet = "/rich.json"\n' });
    const summary = await world.run();
    expect(summary.outcome).toBe("done");
    const [deploy] = world.ran("solana", "program", "deploy");
    expect(deploy.slice(deploy.indexOf("--url"), deploy.indexOf("--url") + 2)).toEqual(["--url", "https://api.devnet.solana.com/"]);
    expect(deploy.slice(deploy.indexOf("--keypair"), deploy.indexOf("--keypair") + 2)).toEqual(["--keypair", "/home/me/wallet.json"]);
    expect(world.ran("anchor", "deploy")).toEqual([]);
  });

  it("sends nothing when the address turns out to be mainnet", async () => {
    const world = new FakeWorld({ chain: { genesisHash: async () => PUBLIC_GENESIS.mainnet } });
    const summary = await world.run();
    expect(summary.deployed).toBeUndefined();
    expect(summary.text).toContain("mainnet");
    expect(world.ran("solana", "program")).toEqual([]);
  });

  it("sends nothing when the network becomes mainnet after the preview", async () => {
    const genesisHash = vi.fn().mockResolvedValueOnce(PUBLIC_GENESIS.devnet).mockResolvedValue(PUBLIC_GENESIS.mainnet);
    const world = new FakeWorld({ chain: { genesisHash } });
    expect(await world.run()).toMatchObject({ outcome: "failed", deployStarted: undefined });
    expect(world.ran("solana", "program")).toEqual([]);
  });

  it("keeps the finished program when the network does not answer", async () => {
    const world = new FakeWorld({ chain: { genesisHash: async () => Promise.reject(new ProviderError("no answer", true)) } });
    const summary = await world.run();
    expect(summary).toMatchObject({ outcome: "done", deployed: undefined });
    expect(summary.text).toContain("not deployed");
  });

  it("explains an empty wallet and does not deploy", async () => {
    const world = new FakeWorld({ chain: { balanceLamports: async () => 0 } });
    const summary = await world.run();
    expect(world.kinds()).toContain("airdrop");
    expect(summary.outcome).toBe("failed");
    expect(summary.text).toMatch(/Your wallet has 0 SOL.*https:\/\/faucet\.solana\.com/);
    expect(world.ran("solana", "program")).toEqual([]);
  });
});

describe("problems found before a deploy", () => {
  const risky = () => new ScriptedClient({ ...answers, review: { ...answers.review, findings: [HIGH] } });

  it("stops on a serious finding", async () => {
    const world = new FakeWorld();
    const summary = await world.run({ client: risky() }, (request) => request.kind !== "override");
    expect(world.asked.at(-1)).toMatchObject({ kind: "override", findings: [HIGH] });
    expect(summary.deployed).toBeUndefined();
    expect(world.ran("solana", "program")).toEqual([]);
  });

  it("continues only after a clear yes", async () => {
    const world = new FakeWorld();
    expect((await world.run({ client: risky() })).deployed).toBeDefined();
    expect(world.kinds()).toEqual(["write", "runCode", "tests", "override", "deploy"]);
  });

  it("stops on failed tests and reports them as failed", async () => {
    const tests = { passed: 0, failed: 1, tests: [{ title: "works", passed: false, error: "no" }] };
    const world = new FakeWorld({ tests });
    const summary = await world.run({}, (request) => request.kind !== "override");
    expect(summary).toMatchObject({ tests, deployed: undefined });
    expect(world.events).toContainEqual(expect.objectContaining({ step: "tests", status: "failed" }));
  });
});

describe("fixing a build", () => {
  it("tests and reviews the fixed file, not the old code", async () => {
    const client = new ScriptedClient();
    const world = new FakeWorld({ builds: [compilerError("E1"), {}] });
    const summary = await world.run({ client });
    expect(summary).toMatchObject({ outcome: "done", fixRounds: 1 });
    for (const purpose of ["tests", "review"] as const) {
      expect(client.prompt(purpose)).toContain("// FIXED");
      expect(client.prompt(purpose)).not.toContain("// OLD");
    }
  });

  it("reports every try to build with its errors", async () => {
    const world = new FakeWorld({ builds: [compilerError("E1"), {}] });
    await world.run();
    const tries = world.events.flatMap((e) => (e.type === "build" ? [[e.attempt, e.status, e.problems]] : []));
    expect(tries).toEqual([
      [1, "running", []],
      [1, "failed", [{ message: "broken", where: `${LIB}:2` }]],
      [2, "running", []],
      [2, "done", []],
    ]);
  });

  /** A patch that always fits, so only the limit on rounds can stop the run. */
  const endless = { ...answers, fix: { patches: [{ file: LIB, search: "\n//", replace: "\n// x" }], needsHumanReview: false } };

  it("stops after three fixes when every build fails in another way", async () => {
    const world = new FakeWorld({ builds: ["E1", "E2", "E3", "E4", "E5"].map(compilerError) });
    const summary = await world.run({ client: new ScriptedClient(endless) });
    expect(summary).toMatchObject({ outcome: "failed", fixRounds: 3 });
    expect(world.ran("anchor", "build")).toHaveLength(4);
    expect(summary.text).toContain("does not build after 3 fixes");
  });

  it("asks for another strategy when the error stays, and gives up the third time", async () => {
    const client = new ScriptedClient(endless);
    const world = new FakeWorld({ builds: [compilerError("E1")] });
    const summary = await world.run({ client });
    expect(client.prompt("fix")).toContain("ALTERNATIVE STRATEGY REQUIRED");
    expect(summary).toMatchObject({ outcome: "failed", fixRounds: 2 });
  });

  it("stops when the AI wants to change a file outside the program", async () => {
    const patch = { file: "Anchor.toml", search: "a", replace: "b" };
    const world = new FakeWorld({ builds: [compilerError("E1")] });
    const summary = await world.run({ client: new ScriptedClient({ ...answers, fix: { patches: [patch], needsHumanReview: false } }) });
    expect(summary.outcome).toBe("failed");
    expect(world.kinds()).not.toContain("fix");
  });
});

describe("a deploy that did not work", () => {
  it.each([
    ["no program ID in the output", { stdout: "{}" }],
    ["an error", { exitCode: 1, stderr: "insufficient funds" }],
    ["another program ID", { stdout: JSON.stringify({ programId: OTHER_WALLET }) }],
  ])("is a failure and is not registered: %s", async (_name, deploy) => {
    const registry = fakeRegistry();
    const world = new FakeWorld({ deploy, registry });
    expect(await world.run()).toMatchObject({ outcome: "failed", deployed: undefined, deployStarted: true, registered: undefined });
    expect(registry.find).not.toHaveBeenCalled();
  });

  it("is a failure when the network does not have the program", async () => {
    const world = new FakeWorld({ chain: { programState: async () => undefined } });
    expect(await world.run()).toMatchObject({ outcome: "failed", deployed: undefined });
  });
});

const entryOf = (registeredBy: string) => ({ entryAddress: "entry", programId: "x", registeredBy, name: "my_vault", description: "d", deployments: 0 });

function fakeRegistry(existing?: Awaited<ReturnType<RegistryService["find"]>>) {
  return {
    find: vi.fn(async () => existing),
    registerCostLamports: async () => 5000,
    register: vi.fn(async () => ({ signature: "reg", entryAddress: "entry" })),
    recordDeployment: vi.fn(async () => ({ signature: "rec", entryAddress: "entry" })),
    takeOver: vi.fn(async () => ({ signature: "over", entryAddress: "entry" })),
  } satisfies RegistryService;
}

describe("the registry", () => {
  it("registers after a yes", async () => {
    const registry = fakeRegistry();
    const world = new FakeWorld({ registry });
    const summary = await world.run();
    expect(summary.registered?.signature).toBe("reg");
    expect(registry.register).toHaveBeenCalledWith({ programId: summary.programId, name: "my_vault", description: "Keeps SOL safe", instructionCount: 1 });
  });

  it("does not register after a no", async () => {
    const registry = fakeRegistry();
    const summary = await new FakeWorld({ registry }).run({}, (request) => request.kind !== "register");
    expect(summary.registered).toBeUndefined();
    expect(registry.register).not.toHaveBeenCalled();
  });

  it("records a new deployment for an entry of the same wallet", async () => {
    const registry = fakeRegistry(entryOf(WALLET));
    await new FakeWorld({ registry }).run();
    expect(registry.recordDeployment).toHaveBeenCalled();
    expect(registry.register).not.toHaveBeenCalled();
  });

  it("offers to take over an entry that another wallet made, and says whose it is", async () => {
    const registry = fakeRegistry(entryOf(OTHER_WALLET));
    const world = new FakeWorld({ registry });
    let from: string | undefined;
    const summary = await world.run({}, (request) => {
      if (request.kind === "register") from = request.offer.takesOverFrom;
      return true;
    });
    expect(from).toBe(OTHER_WALLET);
    expect(summary.registered?.signature).toBe("over");
    expect(registry.takeOver).toHaveBeenCalledWith({ programId: summary.programId, name: "my_vault", description: "Keeps SOL safe", instructionCount: 1 });
    expect(registry.recordDeployment).not.toHaveBeenCalled();
  });

  it("leaves the entry of another wallet alone after a no", async () => {
    const registry = fakeRegistry(entryOf(OTHER_WALLET));
    const summary = await new FakeWorld({ registry }).run({}, (request) => request.kind !== "register");
    expect(summary).toMatchObject({ outcome: "done", registered: undefined });
    expect(summary.deployed).toBeDefined();
    expect(registry.takeOver).not.toHaveBeenCalled();
  });
});

describe("registering a program that is deployed already", () => {
  const deployedWorld = async (registry: RegistryService) => {
    const world = new FakeWorld({ registry });
    await world.run({}, (request) => request.kind !== "register");
    world.commands.length = 0;
    world.asked.length = 0;
    return world;
  };
  const noAi = new ScriptedClient({ plan: new MissingKeyError("gemini") });

  it("registers without an AI, a build or another deploy", async () => {
    const world = await deployedWorld(fakeRegistry());
    const summary = await world.run({ intent: "register", client: noAi });
    expect(summary).toMatchObject({ outcome: "done", registered: { signature: "reg" } });
    expect(world.kinds()).toEqual(["register"]);
    expect([...world.ran("anchor"), ...world.ran("solana", "program")]).toEqual([]);
  });

  it("sends nothing when it is registered already", async () => {
    const registry = fakeRegistry(entryOf(WALLET));
    const world = await deployedWorld(registry);
    registry.recordDeployment.mockClear();
    const summary = await world.run({ intent: "register", client: noAi });
    expect(summary).toMatchObject({ outcome: "done", registered: { entryAddress: "entry" } });
    expect(world.kinds()).toEqual([]);
    expect(registry.recordDeployment).not.toHaveBeenCalled();
  });

  it.each([
    ["it is not deployed", undefined, "Deploy it first"],
    ["it belongs to another wallet", { upgradeAuthority: OTHER_WALLET }, "another wallet"],
  ])("refuses when %s", async (_name, state, text) => {
    const registry = fakeRegistry();
    const world = await deployedWorld(registry);
    world.chain.programState = async () => state;
    const summary = await world.run({ intent: "register", client: noAi });
    expect(summary.outcome).toBe("failed");
    expect(summary.text).toContain(text);
    expect(registry.register).not.toHaveBeenCalled();
  });
});

describe("endings", () => {
  it.each([
    ["no key", new MissingKeyError("gemini"), "No API key"],
    ["wrong key", new AuthError("The key was refused"), "refused"],
  ])("%s", async (_name, error, text) => {
    const world = new FakeWorld();
    const summary = await world.run({ client: new ScriptedClient({ plan: error }) });
    expect(summary.outcome).toBe("failed");
    expect(summary.text).toContain(text);
    expect(fs.readdirSync(world.root)).toEqual([]);
  });

  it("Anchor is not installed", async () => {
    const world = new FakeWorld({ builds: [new ToolNotFoundError("anchor")] });
    const summary = await world.run();
    expect(summary.outcome).toBe("failed");
    expect(summary.failure).toBeInstanceOf(ToolNotFoundError);
  });

  it.each(["plan", "files", "build", "tests", "review", "deploy"])("can be stopped during %s", async (step) => {
    const world = new FakeWorld();
    const abort = new AbortController();
    const host = world.host();
    const summary = await world.run({
      signal: abort.signal,
      host: {
        ...host,
        emit: (event) => {
          host.emit(event);
          if (event.type === "step" && event.step === step && event.status === "running") abort.abort();
        },
      },
    });
    expect(summary.outcome).toBe("cancelled");
    // Once the program is sent, the summary has to say so.
    if (step === "deploy") expect(summary.text).toContain(`deployed at ${summary.programId}`);
    else expect(world.ran("solana", "program")).toEqual([]);
  });

  it("stops when the token limit is reached", async () => {
    const budgets = { maxSteps: 25, maxTokens: 40, maxWallClockSec: 100 };
    expect((await new FakeWorld().run({ budgets })).outcome).toBe("budget_exhausted");
  });

  it("does not replace an existing program with a new one of the same name", async () => {
    const world = new FakeWorld();
    writeProject(world.root, { [LIB]: "mine", "programs/my_vault/Cargo.toml": "[package]" });
    expect((await world.run()).text).toContain("already exists");
    expect(world.read(LIB)).toBe("mine");
  });

  it("does not write through a linked folder", async () => {
    const outside = tempFolder("outside");
    const world = new FakeWorld();
    fs.symlinkSync(outside, path.join(world.root, "programs"), "junction");
    expect((await world.run()).outcome).toBe("failed");
    expect(fs.readdirSync(outside)).toEqual([]);
  });

  it("deploys an existing program without an AI key, after showing that the review is missing", async () => {
    const world = new FakeWorld();
    await world.run({}, (request) => request.kind !== "deploy");
    world.asked.length = 0;
    const noKey = new ScriptedClient({ review: new MissingKeyError("gemini") });
    const summary = await world.run({ intent: "deploy", client: noKey });
    expect(world.asked).toContainEqual(expect.objectContaining({ kind: "override", reviewMissing: true }));
    expect(summary.deployed).toBeDefined();
  });
});
