/** What a new user met when they followed the README with the demo, on a local network. */
import { describe, expect, it, vi } from "vitest";
import { DemoClient } from "../ai/providers/demo";
import type { LlmClient } from "../ai/types";
import { loadConfig } from "../core/config";
import type { RegistryService } from "../agent/host";
import { RegistryMissingError } from "../core/errors";
import { answers, FakeWorld, LIB, ScriptedClient, WALLET, writeProject } from "../test-support/fakeRun";
import { HistoryStore } from "./history";
import { ideaIntent } from "./intent";
import type { WebviewOutgoingMessage } from "./protocol";
import { ChatSession } from "./session";

const DEMO_LIB = "programs/demo_counter/src/lib.rs";

function open(world: FakeWorld, client: LlmClient = new DemoClient(), decline: string[] = []) {
  const sent: WebviewOutgoingMessage[] = [];
  const session: ChatSession = new ChatSession({
    send: (message) => {
      sent.push(message);
      if (message.type === "approval") queueMicrotask(() => session.answer(message.id, !decline.includes(message.kind)));
    },
    history: new HistoryStore(() => 10),
    getClient: async () => client,
    getOptionalClient: async () => client,
    budgets: () => loadConfig({}).budgets,
    workspaceRoot: () => world.root,
    buildContext: () => ({ text: "", blocked: [] }),
    services: () => world.services(),
    network: () => ({ cluster: "localnet", rpcUrl: "http://127.0.0.1:9911/" }),
    runCodeAccepted: () => true,
    acceptRunCode: async () => undefined,
    onSummary: vi.fn(),
  });
  const last = <T extends WebviewOutgoingMessage["type"]>(type: T) =>
    sent.filter((m): m is Extract<WebviewOutgoingMessage, { type: T }> => m.type === type).at(-1);
  return { session, sent, last };
}

describe("the demo", () => {
  it("goes on with the same program after a run that stopped", async () => {
    const world = new FakeWorld();
    const { session, last } = open(world, undefined, ["deploy"]);
    await session.ask("Create a counter", "agent");
    const code = world.read(DEMO_LIB);
    await session.ask("Create a counter", "agent");
    expect(last("runEnded")?.outcome).toBe("done");
    expect(last("error")).toBeUndefined();
    expect(world.read(DEMO_LIB)).toBe(code);
    await session.retry();
    expect(last("runEnded")?.outcome).toBe("done");
  });

  it("says that it cannot change a program, instead of finishing without a change", async () => {
    const { session, last } = open(new FakeWorld(), undefined, ["deploy"]);
    await session.ask("Create a counter", "agent");
    await session.ask("Change demo_counter: go down as well", "agent");
    expect(last("runEnded")?.outcome).toBe("failed");
    expect(last("error")?.text).toMatch(/^The demo cannot change a program/);
    expect(last("error")?.actions[0].action).toBe("chooseAi");
  });

  it("says on the plan that the program is always the same", async () => {
    const { session, sent } = open(new FakeWorld(), undefined, ["deploy"]);
    await session.ask("A shop for cats", "agent");
    expect(sent).toContainEqual({ type: "step", step: "plan", status: "done", text: "demo_counter, the demo's fixed example" });
  });

  it("does not count as a review of the code", async () => {
    const world = new FakeWorld();
    await open(world, new ScriptedClient(answers), ["deploy"]).session.ask("Create a vault", "agent");
    const { session, sent } = open(world);
    await session.start("Deploy my program", "deploy");
    expect(sent).toContainEqual(expect.objectContaining({ type: "approval", kind: "override" }));
    expect(sent).toContainEqual({ type: "step", step: "review", status: "done", text: "No AI review. The built-in checks found nothing" });
  });

  it("shows why a build failed, not that the demo cannot fix it", async () => {
    const world = new FakeWorld({ builds: [{ exitCode: 1, stderr: `error[E1]: broken\n  --> ${DEMO_LIB}:2:1\n` }] });
    const { session, last } = open(world);
    await session.ask("Create a counter", "agent");
    expect(last("error")?.text).toMatch(/^The program does not build\. First error: broken/);
    expect(last("error")?.actions[0].action).not.toBe("fixBuild");
  });
});

describe("a build that fails for another reason than the code", () => {
  const failed = { exitCode: 1, stderr: "    Updating crates.io index\nerror: failed to get `anchor-lang` as a dependency\n\nCaused by:\n  [7] Could not connect to server\n" };

  it("does not ask the AI to change the program", async () => {
    const client = new ScriptedClient(answers);
    const { session, last } = open(new FakeWorld({ builds: [failed] }), client);
    await session.ask("Create a vault", "agent");
    expect(client.calls.filter((call) => call.purpose === "fix")).toEqual([]);
    expect(last("error")?.text).toMatch(/^The build could not download/);
    expect(last("error")?.text).toContain("Could not connect to server");
    expect(last("error")?.actions[0].action).toBe("retry");
  });
});

describe("the next button after a run", () => {
  const failedTests = { passed: 0, failed: 1, tests: [{ title: "keeps the money safe", passed: false }] };
  const asked = (sent: WebviewOutgoingMessage[], kind: string) => sent.filter((m) => m.type === "approval" && m.kind === kind);

  it("Deploy does not forget failed tests: it runs them again and asks", async () => {
    const { session, sent, last } = open(new FakeWorld({ tests: failedTests }), new ScriptedClient(answers), ["override"]);
    await session.ask("Create a vault", "agent");
    expect(last("result")?.actions[0].action).toBe("deploy");
    await session.start("Deploy my program", "deploy");
    expect(asked(sent, "override")).toHaveLength(2);
    expect(JSON.stringify(asked(sent, "override")[1])).toContain("keeps the money safe");
    expect(asked(sent, "deploy")).toEqual([]);
  });

  it("Try again builds the files that are there, and asks for tests only", async () => {
    const offline = { exitCode: 1, stderr: "error: failed to get `anchor-lang` as a dependency\n" };
    const client = new ScriptedClient(answers);
    const { session, last } = open(new FakeWorld({ builds: [offline, {}] }), client, ["deploy"]);
    await session.ask("Create a vault", "agent");
    await session.retry();
    expect(last("runEnded")?.outcome).toBe("done");
    expect(client.calls.map((call) => call.purpose)).toEqual(["plan", "generate", "tests", "review"]);
  });

  it("means the program of the last run when the folder has two", async () => {
    const world = new FakeWorld();
    writeProject(world.root, { "programs/shop/Cargo.toml": '[package]\nname = "shop"\n', "programs/shop/src/lib.rs": "// shop" });
    const { session, last } = open(world, new ScriptedClient(answers), ["deploy"]);
    await session.ask("Create a vault", "agent");
    await session.start("Deploy my program", "deploy");
    expect(last("runEnded")?.outcome).toBe("done");
    expect(last("result")?.programName).toBe("my_vault");
  });
});

describe("the web app", () => {
  const files = {
    "programs/my_vault/Cargo.toml": '[package]\nname = "my_vault"\n',
    [LIB]: "// program",
    "target/idl/my_vault.json": JSON.stringify({ address: "x", instructions: [] }),
  };
  const client = () => new ScriptedClient({ frontend: { files: [{ path: "app/src/App.tsx", content: "// app" }], needsHumanReview: false } });

  it("ends with a result that offers to start it", async () => {
    const world = new FakeWorld();
    writeProject(world.root, files);
    const { session, last } = open(world, client());
    await session.start("Create a web app for my program", "frontend");
    expect(last("result")).toMatchObject({ outcome: "done", actions: [{ action: "startApp" }] });
  });

  it("uses the address of the local network from the settings", async () => {
    const world = new FakeWorld();
    writeProject(world.root, files);
    await open(world, client()).session.start("Create a web app for my program", "frontend");
    expect(world.read("app/src/config.ts")).toContain('RPC_URL = "http://127.0.0.1:9911/"');
  });
});

describe("a local network", () => {
  it("without the registry: says so, and does not offer to register again", async () => {
    const missing = async () => Promise.reject(new RegistryMissingError("localnet"));
    const registry = { find: missing } as unknown as RegistryService;
    const { session, last } = open(new FakeWorld({ registry }), new ScriptedClient(answers));
    await session.ask("Create a vault", "agent");
    const result = last("result");
    expect(result?.text).toContain("has no registry");
    expect(result?.text).not.toContain("try again");
    expect(result?.actions.map((item) => item.action)).not.toContain("register");
    expect(result?.actions[0].action).toBe("frontend");
  });

  it("without SOL: gives the command, not the website of the devnet faucet", async () => {
    const world = new FakeWorld({ settings: { cluster: "localnet" }, chain: { balanceLamports: async () => 0, genesisHash: async () => "local" } });
    const { session, last } = open(world, new ScriptedClient(answers));
    await session.ask("Create a vault", "agent");
    expect(last("error")?.text).toContain(`solana airdrop 10 ${WALLET} --url http://127.0.0.1:8899/`);
    expect(last("error")?.actions.map((item) => item.action)).toEqual(["deploy", "exportReceipt"]);
  });
});

it("the command Build a Program changes a program when the text says so", () => {
  expect(ideaIntent("Change demo_counter: go on", true)).toBe("change");
  expect(ideaIntent("Change demo_counter: go on", false)).toBe("create");
  expect(ideaIntent("What about a tip jar?", true)).toBe("create");
});
