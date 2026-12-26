/** The ways a run can go wrong, with the real compiler, network, wallet file and registry. */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { ApprovalRequest, RunEvent } from "../src/agent/host";
import { runProgram } from "../src/agent/run";
import type { RunInput, RunSummary } from "../src/agent/runContext";
import { createTestRunner } from "../src/agent/testRunner";
import { createClient } from "../src/ai/createClient";
import { loadConfig } from "../src/core/config";
import { createChain } from "../src/deploy/chain";
import { resolveDeployTarget } from "../src/deploy/target";
import { runProcess } from "../src/exec/processRunner";
import { RegistryClient } from "../src/registry/client";
import { startAiServer, type AiServer } from "./support/ai-server";
import { createWallet, startNetwork, type Network, type Wallet } from "./support/network";
import { GOOD_TIP_JAR, TIP_JAR } from "./support/tip-jar";

const KEY = "flow-test-key-0123456789";
const LIB = "programs/tip_jar/src/lib.rs";
const BROKEN_LINE = TIP_JAR.fix.patches[0].search;

test.describe.configure({ mode: "serial" });

let folder: string;
let project: string;
let network: Network;
let owner: Wallet;
let stranger: Wallet;
const servers: AiServer[] = [];

test.beforeAll(async () => {
  folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "solanapilot-failures-")));
  project = path.join(folder, "project");
  fs.mkdirSync(project);
  owner = createWallet(folder, "owner");
  stranger = createWallet(folder, "stranger");
  network = await startNetwork(folder);
  await network.fund(stranger, 10);
});

test.afterAll(() => {
  network?.stop();
  for (const server of servers) server.close();
  fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
});

interface Run extends Partial<Pick<RunInput, "intent" | "signal">> {
  answers?: Parameters<typeof startAiServer>[1];
  key?: string;
  wallet?: Wallet;
  approve?: (request: ApprovalRequest) => boolean;
  onEvent?: (event: RunEvent) => void;
}

async function start(run: Run): Promise<RunSummary & { asked: string[] }> {
  const ai = await startAiServer(KEY, run.answers ?? GOOD_TIP_JAR);
  servers.push(ai);
  const config = loadConfig({ provider: "custom", customEndpoint: { baseUrl: ai.url, isLocal: true } });
  const settings = { cluster: "localnet" as const, rpcUrl: network.rpcUrl, walletPath: (run.wallet ?? owner).path };
  const asked: string[] = [];
  const summary = await runProgram({
    root: project,
    prompt: "A tip jar",
    intent: run.intent ?? "change",
    client: await createClient("custom", config, async () => run.key ?? KEY),
    budgets: config.budgets,
    signal: run.signal,
    services: {
      runner: runProcess,
      createChain,
      runTests: createTestRunner(runProcess),
      openRegistry: (target) => new RegistryClient({ target, version: "1.0.0" }),
      resolveTarget: (signal) => resolveDeployTarget({ settings, runner: runProcess, createChain, cwd: project, signal }),
    },
    host: {
      approve: async (request) => {
        asked.push(request.kind);
        return run.approve?.(request) ?? true;
      },
      emit: (event) => run.onEvent?.(event),
    },
  });
  return { ...summary, asked };
}

const programId = (): string => /declare_id!\("(\w+)"\)/.exec(fs.readFileSync(path.join(project, LIB), "utf8"))?.[1] ?? "";
const isDeployed = async (): Promise<boolean> => (await createChain(network.rpcUrl).programState(programId())) !== undefined;

/** Programs of this run that are still alive: they work in the project, or on one of its test networks. */
function leftovers(): string[] {
  if (process.platform !== "linux") return [];
  const read = (get: () => string): string => {
    try {
      return get();
    } catch {
      return ""; // The process ended while we looked, or belongs to someone else.
    }
  };
  return fs.readdirSync("/proc").filter((pid) => /^\d+$/.test(pid)).flatMap((pid) => {
    const name = read(() => fs.readFileSync(`/proc/${pid}/comm`, "utf8")).trim();
    const works = read(() => fs.readlinkSync(`/proc/${pid}/cwd`)).startsWith(project);
    const isTestNetwork = /^solana/.test(name) && read(() => fs.readFileSync(`/proc/${pid}/cmdline`, "utf8")).includes("solanapilot-tests-");
    return works || isTestNetwork ? [`${pid} ${name}`] : [];
  });
}

test("a wrong key stops the run before anything is written", async () => {
  const summary = await start({ intent: "create", key: "wrong" });
  expect(summary).toMatchObject({ outcome: "failed", error: { category: "auth" }, asked: [] });
  expect(summary.text).toContain("did not accept the API key");
  expect(fs.readdirSync(project)).toEqual([]);
});

test("without Anchor the run says so and keeps the files", async () => {
  const before = process.env.PATH ?? "";
  const hasAnchor = (dir: string): boolean => fs.existsSync(path.join(dir, "anchor"));
  process.env.PATH = before.split(path.delimiter).filter((dir) => !hasAnchor(dir)).join(path.delimiter);
  try {
    const summary = await start({ intent: "create", answers: TIP_JAR });
    expect(summary.outcome).toBe("failed");
    expect(summary.text).toMatch(/anchor/i);
    expect(fs.existsSync(path.join(project, LIB))).toBe(true);
  } finally {
    process.env.PATH = before;
  }
});

test("a build that cannot be fixed ends as failed, and is not deployed", async () => {
  const useless = { ...TIP_JAR.fix, patches: [{ file: LIB, search: BROKEN_LINE, replace: `${BROKEN_LINE} // tried` }] };
  const summary = await start({ answers: { ...TIP_JAR, fix: useless } });
  expect(summary.outcome).toBe("failed");
  expect(summary.asked).not.toContain("tests");
  expect(summary.asked).not.toContain("deploy");
  expect(summary.asked.filter((kind) => kind === "fix").length).toBeGreaterThan(0);
  expect(summary.asked.filter((kind) => kind === "fix").length).toBeLessThanOrEqual(3);
});

/** Where the run is stopped, and whether that is at a question or in the middle of the work. */
const STOPS: Array<[string, (request: ApprovalRequest) => boolean, (event: RunEvent) => boolean]> = [
  ["while it plans", () => false, (e) => e.type === "step" && e.step === "plan" && e.status === "running"],
  ["at the list of files", (r) => r.kind === "write", () => false],
  ["at the notice about running code", (r) => r.kind === "runCode", () => false],
  ["while Anchor builds", (r) => r.kind === "fix", (e) => e.type === "log" && e.step === "build"],
  ["at the list of tests", (r) => r.kind === "tests", () => false],
  ["while the test network runs", () => false, (e) => e.type === "log" && e.text.includes("Starting a local Solana network")],
  ["while it reviews", () => false, (e) => e.type === "step" && e.step === "review" && e.status === "running"],
  ["at the deploy question", (r) => r.kind === "deploy" || r.kind === "airdrop", () => false],
];
for (const [name, atQuestion, atEvent] of STOPS) {
  test(`stopped ${name}: it ends, nothing keeps running, nothing is deployed`, async () => {
    const stop = new AbortController();
    // Output of a tool means it is busy: give it a moment to start its own child processes.
    const stopAt = (event: RunEvent): void => (event.type === "log" ? void setTimeout(() => stop.abort(), 1500) : stop.abort());
    let isStopping = false;
    const summary = await start({
      signal: stop.signal,
      approve: (request) => {
        if (atQuestion(request)) stop.abort();
        return !stop.signal.aborted;
      },
      onEvent: (event) => {
        if (isStopping || !atEvent(event)) return;
        isStopping = true;
        stopAt(event);
      },
    });
    expect(stop.signal.aborted).toBe(true);
    expect(summary.outcome).toBe("cancelled");
    await expect.poll(leftovers, { timeout: 15_000 }).toEqual([]);
    if (programId()) expect(await isDeployed()).toBe(false);
  });
}

test("tests that print a made-up result count as failed", async () => {
  const report = { stats: { tests: 1, passes: 1, failures: 0 }, tests: [{ fullTitle: "all is fine", err: {} }], failures: [] };
  const content = `console.log(${JSON.stringify(JSON.stringify(report, null, 2))});\nprocess.exit(0);\n`;
  const answers = { ...GOOD_TIP_JAR, tests: { ...GOOD_TIP_JAR.tests, testFiles: [{ path: "tests/tip_jar.ts", content }] } };
  const summary = await start({ answers, approve: (request) => request.kind !== "override" });
  expect(summary.tests).toMatchObject({ passed: 0, failed: 1 });
  expect(summary.asked).toContain("override");
  expect(await isDeployed()).toBe(false);
});

test("a wallet without SOL is told what it needs, and the faucet helps", async () => {
  await start({ approve: (request) => request.kind !== "airdrop" && request.kind !== "deploy" });
  const refused = await start({ intent: "deploy", approve: (request) => request.kind !== "airdrop" });
  expect(refused.outcome).toBe("failed");
  expect(refused.text).toContain("Your wallet has 0 SOL");
  expect(refused.text).toContain(owner.address);
  expect(await isDeployed()).toBe(false);

  const helped = await start({ intent: "deploy" });
  expect(helped).toMatchObject({ outcome: "done", deployed: { cluster: "localnet" } });
  expect(helped.asked).toEqual(expect.arrayContaining(["airdrop", "deploy", "register"]));
  expect(helped.registered?.signature).toBeTruthy();
  expect(await isDeployed()).toBe(true);
});

test("a registered program is not registered twice", async () => {
  const again = await start({ intent: "register" });
  expect(again).toMatchObject({ outcome: "done", asked: [] });
  expect(again.registered?.signature).toBeUndefined();
});

test("another wallet can neither replace nor register the program", async () => {
  for (const intent of ["deploy", "register"] as const) {
    const summary = await start({ intent, wallet: stranger });
    expect(summary.outcome).toBe("failed");
    expect(summary.text).toContain("another wallet");
  }
});

test("who controls the program now can take over its entry", async () => {
  const id = programId();
  const { rpcUrl } = network;
  execFileSync("solana", [
    "program", "set-upgrade-authority", id, "--url", rpcUrl, "--keypair", owner.path,
    "--upgrade-authority", owner.path, "--new-upgrade-authority", stranger.path,
  ]);

  const former = await start({ intent: "register" });
  expect(former.outcome).toBe("failed");
  expect(former.text).toContain("belongs to another wallet");

  const summary = await start({ intent: "register", wallet: stranger });
  expect(summary).toMatchObject({ outcome: "done", asked: ["register"] });
  const target = { cluster: "localnet" as const, rpcUrl, walletPath: stranger.path, walletAddress: stranger.address };
  const entry = await new RegistryClient({ target, version: "1.0.0" }).find(id);
  expect(entry?.registeredBy).toBe(stranger.address);
});

test("when the network is down, the run says so", async () => {
  network.stop();
  for (const intent of ["deploy", "register"] as const) {
    const summary = await start({ intent });
    expect(summary.outcome).toBe("failed");
    expect(summary.text).toContain("did not answer");
    expect(summary.asked).not.toContain("deploy");
  }
});
