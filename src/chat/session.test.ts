import { describe, expect, it, vi } from "vitest";
import { MissingKeyError } from "../ai/createClient";
import { loadConfig } from "../core/config";
import { ToolNotFoundError } from "../exec/resolveExecutable";
import { answers, FakeWorld, LIB, ScriptedClient } from "../test-support/fakeRun";
import { HistoryStore } from "./history";
import { detectIntent, needsBuildMode } from "./intent";
import type { ApprovalView, WebviewOutgoingMessage } from "./protocol";
import { ChatSession, type SessionDeps } from "./session";

function openSession(options: { world?: FakeWorld; client?: ScriptedClient; answer?: (view: ApprovalView) => boolean | undefined } & Partial<SessionDeps> = {}) {
  const { world = new FakeWorld(), client = new ScriptedClient(), answer = () => true, ...rest } = options;
  const sent: WebviewOutgoingMessage[] = [];
  let accepted = false;
  const session: ChatSession = new ChatSession({
    send: (message) => {
      sent.push(message);
      if (message.type !== "approval") return;
      const decision = answer(message);
      if (decision !== undefined) queueMicrotask(() => session.answer(message.id, decision));
    },
    history: new HistoryStore(() => 10),
    getClient: async () => client,
    getOptionalClient: async () => client,
    budgets: () => loadConfig({}).budgets,
    workspaceRoot: () => world.root,
    buildContext: () => ({ text: "<file>", blocked: [] }),
    services: () => world.services(),
    network: () => ({ cluster: "devnet", rpcUrl: "https://api.devnet.solana.com" }),
    runCodeAccepted: () => accepted,
    acceptRunCode: async () => void (accepted = true),
    onSummary: vi.fn(),
    ...rest,
  });
  const of = <T extends WebviewOutgoingMessage["type"]>(type: T) => sent.filter((m): m is Extract<WebviewOutgoingMessage, { type: T }> => m.type === type);
  return { session, sent, of, world, client };
}

describe("the panel's session", () => {
  it("shows files with their changes before writing, and network, wallet, balance and cost before a deploy", async () => {
    const { session, of, world } = openSession();
    await session.ask("Create a vault", "agent");
    const [write] = of("approval");
    expect(write).toMatchObject({ kind: "write", decline: "Cancel" });
    expect(write.files).toContainEqual(expect.objectContaining({ path: LIB, isNew: true, removed: 0 }));
    const deploy = of("approval").find((view) => view.kind === "deploy");
    const text = JSON.stringify(deploy?.details);
    for (const label of ["Network", "Wallet", "Balance", "Cost"]) expect(text).toContain(label);
    expect(of("runEnded")).toEqual([{ type: "runEnded", outcome: "done" }]);
    expect(world.has(LIB)).toBe(true);
  });

  it("explains running AI-written code once", async () => {
    const { session, of } = openSession({ answer: (view) => view.kind !== "deploy" });
    await session.ask("Create a vault", "agent");
    await session.ask("Deploy it", "agent");
    expect(of("approval").filter((view) => view.kind === "runCode")).toHaveLength(1);
  });

  it("a stop while a question is open means no", async () => {
    const { session, of, world } = openSession({ answer: () => undefined });
    const run = session.ask("Create a vault", "agent");
    await vi.waitFor(() => expect(of("approval")).toHaveLength(1));
    session.cancel();
    await run;
    expect(of("approvalClosed")).toEqual([expect.objectContaining({ approved: false })]);
    expect(of("runEnded")[0].outcome).toBe("cancelled");
    expect(world.has(LIB)).toBe(false);
  });

  it("ignores an answer to a question nobody asked", async () => {
    const { session, of } = openSession({ answer: () => undefined });
    const run = session.ask("Create a vault", "agent");
    await vi.waitFor(() => expect(of("approval")).toHaveLength(1));
    session.answer("made-up", true);
    expect(of("approvalClosed")).toEqual([]);
    session.cancel();
    await run;
  });

  it("does one thing at a time", async () => {
    const { session, of } = openSession({ answer: () => undefined });
    const run = session.ask("Create a vault", "agent");
    await vi.waitFor(() => expect(of("approval")).toHaveLength(1));
    await session.ask("Create another", "agent");
    expect(of("runStarted")).toHaveLength(1);
    expect(of("notice")[0].text).toContain("still going");
    session.cancel();
    await run;
  });

  it("offers to add a key when none is saved", async () => {
    const { session, of } = openSession({ getClient: async () => Promise.reject(new MissingKeyError("gemini")) });
    await session.ask("What is a PDA?", "ask");
    expect(of("error")[0].actions[0]).toEqual({ action: "setKey", label: "Add a key" });
  });

  it("tries again with the same request, and changes the program when it was already written", async () => {
    const world = new FakeWorld({ builds: [new ToolNotFoundError("anchor"), {}] });
    const { session, of } = openSession({ world });
    await session.ask("Create a vault", "agent");
    expect(of("error")[0].changed).toContain("written and stay in your folder. Nothing was deployed.");
    await session.retry();
    expect(of("userMessage").at(-1)?.text).toBe("Create a vault");
    expect(of("runEnded").at(-1)?.outcome).toBe("done");
    expect(of("result").at(-1)?.address).toBeTruthy();
  });

  it("asks the AI to repair a build that failed, with the error", async () => {
    const broken = { exitCode: 1, stderr: `error[E1]: broken\n  --> ${LIB}:2:1\n` };
    const patch = { file: LIB, search: "\n//", replace: "\n// x" };
    const client = new ScriptedClient({ ...answers, fix: { patches: [patch], needsHumanReview: false } });
    const { session, of } = openSession({ world: new FakeWorld({ builds: [broken] }), client });
    await session.ask("Create a vault", "agent");
    expect(of("error")[0].actions[0]).toEqual({ action: "fixBuild", label: "Ask the AI to fix it" });
    await session.fixBuild();
    expect(of("userMessage").at(-1)?.text).toMatch(/^Fix my_vault\..*First error: broken/);
  });

  it("says which steps can come, and none for a question", async () => {
    const { session, of } = openSession({ client: new ScriptedClient({ ...answers, chat: "hello" }) });
    await session.ask("What is a PDA?", "ask");
    await session.ask("Create a vault", "agent");
    await session.start("Register my program", "register");
    expect(of("runStarted").map((message) => message.steps.length)).toEqual([0, 7, 1]);
  });

  it("still answers long after the window was opened", async () => {
    vi.useFakeTimers();
    try {
      const { session, of } = openSession({ client: new ScriptedClient({ chat: "hello" }) });
      vi.setSystemTime(Date.now() + 60 * 60_000);
      await session.ask("What is a PDA?", "ask");
      expect(of("response")).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("Ask mode never starts a build", async () => {
    const { session, of, world, client } = openSession();
    await session.ask("Create a vault program", "ask");
    expect(of("notice")[0].text).toContain("Switch to Build");
    expect(client.calls).toEqual([]);
    expect(world.commands).toEqual([]);
  });
});

describe("what a message means", () => {
  it.each([
    ["Create a counter and deploy it", false, "create"],
    ["a tip jar for my stream", false, "create"],
    ["Add a reset instruction", true, "change"],
    ["Add a reset instruction", false, "create"],
    ["Change my_vault: write the token program's address to the log", true, "change"],
    ["Deploy my program", true, "deploy"],
    ["Create a web app for my program", true, "frontend"],
    ["How do I deploy a program?", true, "talk"],
  ])("%s", (text, hasPrograms, intent) => expect(detectIntent(text, hasPrograms)).toBe(intent));

  it("questions about building are still questions", () => {
    expect(needsBuildMode("How do I create a token?")).toBe(false);
    expect(needsBuildMode("deploy it")).toBe(true);
  });
});
