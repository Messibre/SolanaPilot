import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MockLlmClient } from "../ai/providers/mock";
import type { ProcessRunner } from "../deploy/types";
import { ChatPanel } from "./panel";
import type { WebviewOutgoingMessage } from "./protocol";

// The vscode boundary: a fake webview panel that records what the extension posts and lets the test
// deliver webview messages. Everything behind it (ChatPanel, handlers, PipelineMachine, stages,
// PreviewManager, file writes) is the real code.
const host = vi.hoisted(() => ({
  workspaceRoot: "",
  posted: [] as unknown[],
  receive: undefined as undefined | ((msg: unknown) => Promise<void>),
  dispose: undefined as undefined | (() => void),
}));

vi.mock("vscode", () => {
  const uri = (p: string) => ({ fsPath: p, toString: () => `file://${p}` });
  return {
    ViewColumn: { Beside: 2 },
    ConfigurationTarget: { Global: 1 },
    Uri: {
      file: (p: string) => uri(p),
      joinPath: (base: { fsPath: string }, ...parts: string[]) => uri(path.join(base.fsPath, ...parts)),
    },
    workspace: {
      get workspaceFolders() {
        return [{ uri: { fsPath: host.workspaceRoot } }];
      },
      getConfiguration: () => ({ get: <T>(_key: string, fallback: T) => fallback }),
    },
    window: {
      createWebviewPanel: () => ({
        webview: {
          cspSource: "vscode-resource:",
          html: "",
          asWebviewUri: (u: unknown) => u,
          postMessage: async (msg: unknown) => {
            host.posted.push(msg);
            return true;
          },
          onDidReceiveMessage: (cb: (msg: unknown) => Promise<void>) => {
            host.receive = cb;
          },
        },
        reveal: () => undefined,
        onDidDispose: (cb: () => void) => {
          host.dispose = cb;
        },
      }),
    },
  };
});

const LIB_RS = "programs/my_vault/src/lib.rs";
const BROKEN_LIB = `use anchor_lang::prelude::*;
declare_id!("11111111111111111111111111111111");
#[program]
pub mod my_vault {
    use super::*;
    pub fn initialize(_ctx: Context<Initialize>) -> Result<()> { Ok(brokn()) }
}
#[derive(Accounts)]
pub struct Initialize {}
`;

const responses = {
  plan: {
    programName: "my_vault",
    description: "A secure vault program",
    accounts: [{ name: "Vault", description: "Holds funds" }],
    instructions: [{ name: "initialize", description: "Initializes the vault" }],
    risks: [],
    needsHumanReview: false,
  },
  generate: {
    type: "full_program",
    programName: "my_vault",
    description: "A secure vault program",
    files: [{ path: LIB_RS, content: BROKEN_LIB }],
    needsHumanReview: false,
  },
  fix: {
    patches: [{ file: LIB_RS, search: "Ok(brokn())", replace: "Ok(())" }],
    needsHumanReview: false,
  },
  test: {
    testFiles: [{ path: "tests/my_vault.ts", content: 'describe("my_vault", () => { it("initializes", async () => {}); });' }],
    coverage: [{ instructionName: "initialize", hasHappyPath: true, hasFailurePath: true }],
    needsHumanReview: false,
  },
  review: {
    summary: "One issue",
    findings: [
      { severity: "medium", location: "initialize", issue: "Vault has no authority", suggestion: "Add has_one = authority" },
    ],
    needsHumanReview: false,
  },
};

/** cargo check fails once with a real-looking compiler error, then passes after the FIX patch. */
function fakeCargo(): { runner: ProcessRunner; calls: string[] } {
  const calls: string[] = [];
  const runner: ProcessRunner = async (file, args) => {
    calls.push(`${file} ${args.join(" ")}`);
    if (calls.length === 1) {
      return {
        exitCode: 1,
        stdout: "",
        stderr: `error[E0425]: cannot find function \`brokn\` in this scope\n  --> ${LIB_RS}:6:70`,
      };
    }
    return { exitCode: 0, stdout: "Finished dev [unoptimized] target(s)", stderr: "" };
  };
  return { runner, calls };
}

const BUDGETS = { maxSteps: 25, maxTokens: 100_000, maxWallClockSec: 300 };

function openPanel(client: MockLlmClient, runner: ProcessRunner) {
  ChatPanel.createOrShow(
    { extensionUri: { fsPath: "/ext" }, extensionPath: "/ext" } as never,
    { agentDeps: () => ({ client, budgets: BUDGETS, runner }) },
  );
  const receive = host.receive;
  if (!receive) throw new Error("panel did not register a message handler");
  return receive;
}

/** One line per posted message; pipeline events carry their stage/status or numbers. */
function eventLine(raw: unknown): string {
  const m = raw as WebviewOutgoingMessage;
  if (m.type === "pipelineStage") return `pipelineStage ${m.stage} ${m.status}`;
  if (m.type === "budget") return `budget ${m.usedSteps}/${m.maxSteps}`;
  if (m.type === "runEnded") return `runEnded ${m.outcome}`;
  return m.type;
}

function posted<T extends WebviewOutgoingMessage["type"]>(type: T): WebviewOutgoingMessage[] {
  return (host.posted as WebviewOutgoingMessage[]).filter((m) => m.type === type);
}

describe("ChatPanel Agent mode drives the real pipeline (mock provider)", () => {
  beforeEach(() => {
    host.workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), "solanapilot-panel-"));
    host.posted = [];
  });

  afterEach(() => {
    host.dispose?.();
    fs.rmSync(host.workspaceRoot, { recursive: true, force: true });
  });

  it("emits stage, budget, build log, findings, receipt and runEnded in order", async () => {
    const client = new MockLlmClient();
    for (const r of [responses.plan, responses.generate, responses.fix, responses.test, responses.review]) {
      client.enqueueResponse(JSON.stringify(r));
    }
    const cargo = fakeCargo();
    const receive = openPanel(client, cargo.runner);

    const run = receive({ type: "ask", text: "Create a vault program", mode: "agent" });
    await vi.waitFor(() => expect(posted("workspacePreview")).toHaveLength(1));
    // The preview gates the write: nothing is on disk until the user chooses "write".
    expect(fs.existsSync(path.join(host.workspaceRoot, LIB_RS))).toBe(false);
    const previewId = posted("workspacePreview")[0].previewId;
    await receive({ type: "workspacePreviewChoice", previewId, choice: "write" });
    await run;

    expect(host.posted.map(eventLine)).toEqual([
      "thinking",
      "budget 0/25",
      "pipelineStage PLAN running",
      "budget 1/25",
      "pipelineStage PLAN completed",
      "pipelineStage GENERATE running",
      "budget 2/25",
      "workspacePreview",
      "pipelineStage GENERATE completed",
      "pipelineStage BUILD running",
      "buildLog",
      "budget 3/25",
      "buildLog",
      "pipelineStage BUILD completed",
      "pipelineStage FIX running",
      "pipelineStage FIX completed",
      "pipelineStage BUILD running",
      "pipelineStage BUILD completed",
      "pipelineStage TEST running",
      "budget 4/25",
      "pipelineStage TEST completed",
      "pipelineStage REVIEW running",
      "budget 5/25",
      "reviewFindings",
      "pipelineStage REVIEW completed",
      "receipt",
      "response",
      "runEnded done",
    ]);

    expect(client.getCallCount()).toBe(5);
    expect(cargo.calls).toEqual(["cargo check", "cargo check"]);
    // The FIX patch was applied to the file the pipeline wrote.
    expect(fs.readFileSync(path.join(host.workspaceRoot, LIB_RS), "utf8")).toContain("Ok(())");

    const logs = posted("buildLog");
    expect(logs[0].text).toContain("error[E0425]");
    expect(logs[1].text).toContain("Finished dev");
    expect(posted("reviewFindings")[0].findings).toEqual([
      { severity: "medium", title: "initialize: Vault has no authority" },
    ]);
    const receipt = new Map(posted("receipt")[0].items?.map((i) => [i.label, i.value]));
    expect(receipt.get("Outcome")).toBe("done");
    expect(receipt.get("Program")).toBe("my_vault");
    expect(receipt.get("Files written")).toBe("1");
    expect(receipt.get("Model calls")).toBe("5 / 25");
    expect(receipt.get("Fix rounds")).toBe("1");
    expect(receipt.get("Review findings")).toBe("1");
    expect(posted("response")[0].text).toContain(`- ${LIB_RS}`);
  });

  it("declining the preview ends the run cancelled with nothing written", async () => {
    const client = new MockLlmClient();
    client.enqueueResponse(JSON.stringify(responses.plan)).enqueueResponse(JSON.stringify(responses.generate));
    const cargo = fakeCargo();
    const receive = openPanel(client, cargo.runner);

    const run = receive({ type: "ask", text: "Create a vault program", mode: "agent" });
    await vi.waitFor(() => expect(posted("workspacePreview")).toHaveLength(1));
    const previewId = posted("workspacePreview")[0].previewId;
    await receive({ type: "workspacePreviewChoice", previewId, choice: "cancel" });
    await run;

    expect(host.posted.map(eventLine).slice(-4)).toEqual([
      "pipelineStage GENERATE failed",
      "receipt",
      "response",
      "runEnded cancelled",
    ]);
    expect(fs.existsSync(path.join(host.workspaceRoot, LIB_RS))).toBe(false);
    expect(cargo.calls).toEqual([]);
  });

  it("stops with budget_exhausted when the step budget runs out", async () => {
    const client = new MockLlmClient();
    for (const r of [responses.plan, responses.generate, responses.fix]) {
      client.enqueueResponse(JSON.stringify(r));
    }
    const cargo = fakeCargo();
    ChatPanel.createOrShow({ extensionUri: { fsPath: "/ext" }, extensionPath: "/ext" } as never, {
      agentDeps: () => ({ client, budgets: { ...BUDGETS, maxSteps: 2 }, runner: cargo.runner }),
    });
    const receive = host.receive;
    if (!receive) throw new Error("panel did not register a message handler");

    const run = receive({ type: "ask", text: "Create a vault program", mode: "agent" });
    await vi.waitFor(() => expect(posted("workspacePreview")).toHaveLength(1));
    await receive({ type: "workspacePreviewChoice", previewId: posted("workspacePreview")[0].previewId, choice: "write" });
    await run;

    // The third model call (FIX) exceeds maxSteps=2 and is never sent to the provider.
    expect(client.getCallCount()).toBe(2);
    expect(host.posted.map(eventLine).slice(-3)).toEqual(["pipelineStage BUILD failed", "receipt", "runEnded budget_exhausted"]);
    expect(posted("runEnded")[0].text).toContain("Step budget exhausted");
  });

  it("Cancel run aborts the in-flight provider request and stops the pipeline", async () => {
    const client = new MockLlmClient();
    // The PLAN request would take a minute; only an abort ends it early.
    client.enqueueResponse(JSON.stringify(responses.plan), 60_000);
    client.enqueueResponse(JSON.stringify(responses.generate));
    const cargo = fakeCargo();
    const receive = openPanel(client, cargo.runner);

    const run = receive({ type: "ask", text: "Create a vault program", mode: "agent" });
    await vi.waitFor(() => expect(client.getCallCount()).toBe(1));
    const signal = client.calls[0].signal;
    expect(signal?.aborted).toBe(false);

    await receive({ type: "cancelRun" });
    expect(signal?.aborted).toBe(true);
    await run; // settles now because the request was aborted, not after the 60 s delay

    expect(client.getCallCount()).toBe(1); // no GENERATE request after the cancel
    expect(cargo.calls).toEqual([]);
    expect(fs.existsSync(path.join(host.workspaceRoot, LIB_RS))).toBe(false);
    // Late pipeline events of the cancelled run are dropped: runEnded cancelled is the last message.
    expect(host.posted.map(eventLine).slice(-3)).toEqual([
      "pipelineStage PLAN running",
      "budget 1/25",
      "runEnded cancelled",
    ]);
  }, 10_000);
});
