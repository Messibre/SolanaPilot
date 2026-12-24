import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Logger } from "../core/logger";
import { FakeWorld, LIB, ScriptedClient } from "../test-support/fakeRun";
import { ChatPanel } from "./panel";
import type { WebviewOutgoingMessage } from "./protocol";

// The VS Code boundary: records what the extension posts and lets the test speak as the page.
const host = vi.hoisted(() => ({
  root: "",
  config: {} as Record<string, unknown>,
  posted: [] as unknown[],
  html: [] as string[],
  executed: [] as unknown[][],
  receive: undefined as undefined | ((message: unknown) => Promise<void>),
  dispose: undefined as undefined | (() => void),
}));

vi.mock("vscode", () => {
  const uri = (p: string) => ({ fsPath: p, toString: () => `file://${p}` });
  return {
    ConfigurationTarget: { Global: 1 },
    Uri: { file: uri, parse: uri, joinPath: (base: { fsPath: string }, ...parts: string[]) => uri(path.join(base.fsPath, ...parts)) },
    env: { openExternal: async () => true },
    commands: { executeCommand: async (...args: unknown[]) => void host.executed.push(args) },
    workspace: {
      get workspaceFolders() {
        return host.root ? [{ uri: uri(host.root) }] : undefined;
      },
      getConfiguration: () => ({
        get: (key: string) => host.config[key],
        inspect: (key: string) => ({ globalValue: host.config[key] }),
        update: async (key: string, value: unknown) => void (host.config[key] = value),
      }),
    },
    window: {
      visibleTextEditors: [],
    },
  };
});

/** VS Code opens the view: what the user sees when they click the icon. */
const view = () =>
  ({
    webview: {
      cspSource: "vscode-resource:",
      set html(value: string) {
        host.html.push(value);
      },
      asWebviewUri: (u: unknown) => u,
      postMessage: async (message: unknown) => host.posted.push(message) > 0,
      onDidReceiveMessage: (callback: (message: unknown) => Promise<void>) => void (host.receive = callback),
    },
    onDidDispose: (callback: () => void) => void (host.dispose = callback),
  }) as unknown as Parameters<ChatPanel["resolveWebviewView"]>[0];

const slots = new Map<string, string>();
const state = new Map<string, unknown>();
const context = {
  extensionUri: { fsPath: "/ext" },
  extensionPath: "/ext",
  secrets: { get: async (name: string) => slots.get(name), store: vi.fn(), delete: vi.fn(), onDidChange: vi.fn() },
  globalState: { get: (key: string) => state.get(key), update: async (key: string, value: unknown) => void state.set(key, value) },
} as unknown as ConstructorParameters<typeof ChatPanel>[0];

const of = <T extends WebviewOutgoingMessage["type"]>(type: T) =>
  (host.posted as WebviewOutgoingMessage[]).filter((m): m is Extract<WebviewOutgoingMessage, { type: T }> => m.type === type);

let world: FakeWorld;
function open(client?: ScriptedClient) {
  const panel = new ChatPanel(context, {
    logger: new Logger({ sinks: [] }),
    runner: world.runner,
    createClient: client && (async () => client),
  });
  panel.resolveWebviewView(view());
  return { panel, receive: (message: unknown) => host.receive?.(message) ?? Promise.resolve() };
}

beforeEach(() => {
  world = new FakeWorld();
  Object.assign(host, { root: world.root, config: { provider: "gemini" }, posted: [], html: [], executed: [] });
  slots.clear();
  state.clear();
});
afterEach(() => host.dispose?.());

describe("the panel", () => {
  it("tells the page which setup steps are missing", async () => {
    const { panel, receive } = open();
    await receive({ type: "ready" });
    expect(of("settings")[0]).toMatchObject({ provider: "gemini", key: "missing", hasFolder: true, tools: undefined });
    expect(of("settings").at(-1)?.tools?.length).toBeGreaterThan(0);
    slots.set("solanaPilot.key.gemini", "AIzaSaved");
    panel.refresh();
    await vi.waitFor(() => expect(of("settings").at(-1)?.key).toBe("saved"));
    expect(JSON.stringify(host.posted)).not.toContain("AIzaSaved");
  });

  it("uses a new nonce every time it opens", () => {
    const { panel } = open();
    host.dispose?.();
    panel.resolveWebviewView(view());
    const nonces = host.html.map((html) => /'nonce-([^']+)'/.exec(html)?.[1]);
    expect(nonces[0]?.length).toBeGreaterThanOrEqual(32);
    expect(nonces[0]).not.toBe(nonces[1]);
  });

  it("is opened by a command that starts a run", async () => {
    const { panel, receive } = open(new ScriptedClient());
    const run = panel.start("Create a vault", "create");
    expect(host.executed).toEqual([["solanaPilot.panel.focus"]]);
    await receive({ type: "cancelRun" });
    host.dispose?.();
    await run;
  });

  it("keeps a run started by a command until the page is ready", async () => {
    const { panel, receive } = open(new ScriptedClient());
    const run = panel.start("Create a vault", "create");
    await vi.waitFor(() => expect(world.commands.length + 1).toBeGreaterThan(0));
    expect(host.posted).toEqual([]);
    await receive({ type: "ready" });
    await vi.waitFor(() => expect(of("approval")).toHaveLength(1));
    expect(of("userMessage")[0].text).toBe("Create a vault");
    await receive({ type: "cancelRun" });
    await run;
  });

  it("closing the panel stops the run", async () => {
    const { receive } = open(new ScriptedClient());
    await receive({ type: "ready" });
    const run = receive({ type: "ask", text: "Create a vault", mode: "agent" });
    await vi.waitFor(() => expect(of("approval")).toHaveLength(1));
    host.dispose?.();
    await run;
    expect(world.has(LIB)).toBe(false);
  });

  it("keeps the last run for the report", async () => {
    const { panel, receive } = open(new ScriptedClient());
    await receive({ type: "ready" });
    const run = receive({ type: "ask", text: "Create a vault", mode: "agent" });
    await vi.waitFor(() => expect(of("approval")).toHaveLength(1));
    await receive({ type: "approval", id: of("approval")[0].id, approved: false });
    await run;
    expect(panel.lastReceipt).toMatchObject({ outcome: "cancelled", programName: "my_vault" });
    expect(panel.lastReceipt).not.toHaveProperty("failure");
  });

  it("ignores messages that are not part of the protocol", async () => {
    const { receive } = open(new ScriptedClient());
    await receive({ type: "ready" });
    const before = host.posted.length;
    await receive({ type: "workbench.action.terminal.new" });
    await receive({ type: "action", action: "rm" });
    expect(host.posted).toHaveLength(before);
    expect(host.executed).toEqual([]);
  });
});
