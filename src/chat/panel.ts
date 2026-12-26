/** The SolanaPilot panel: connects the web page, the session and VS Code. */

import { randomBytes } from "node:crypto";
import * as path from "node:path";
import * as vscode from "vscode";
import { createTestRunner } from "../agent/testRunner";
import type { RunSummary } from "../agent/runContext";
import { modelFor } from "../ai/createClient";
import { PROVIDERS } from "../ai/models";
import type { LlmClient } from "../ai/types";
import type { Logger } from "../core/logger";
import type { ProviderId } from "../core/validation";
import { createChain } from "../deploy/chain";
import { resolveDeployTarget } from "../deploy/target";
import { runProcess } from "../exec/processRunner";
import { checkTools, type ToolCheck } from "../exec/toolCheck";
import type { ProcessRunner } from "../exec/types";
import { RegistryClient } from "../registry/client";
import { showDiff } from "../vscodeAdapters/diffView";
import { getProviderKey } from "../vscodeAdapters/secretStorage";
import { createGateway, readConfig, readDeploySettings, saveProvider, settings } from "../vscodeAdapters/settings";
import { buildWorkspaceContext } from "../workspace/context";
import { HistoryStore } from "./history";
import { buildChatHtml } from "./html";
import {
  safeParseIncomingWebviewMessage,
  type IncomingWebviewMessage,
  type PanelAction,
  type PanelSettings,
  type WebviewOutgoingMessage,
} from "./protocol";
import { errorMessage } from "./results";
import { ChatSession, type SessionDeps } from "./session";

const RUN_CODE_KEY = "solanaPilot.runCodeAccepted";
const PROVIDER_CHOSEN_KEY = "solanaPilot.providerChosen";

export interface ChatPanelDeps {
  logger: Logger;
  /** Replaced in tests. */
  runner?: ProcessRunner;
  createClient?: () => Promise<LlmClient>;
}

export function workspaceRoot(): string | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

/** Lives in the side bar, so it stays visible next to the diffs it asks about. */
export class ChatPanel implements vscode.WebviewViewProvider {
  public static readonly viewId = "solanaPilot.panel";

  private view: vscode.WebviewView | undefined;
  private lastSummary: RunSummary | undefined;
  private readonly session: ChatSession;
  private readonly history: HistoryStore;
  private readonly runner: ProcessRunner;
  private tools: ToolCheck[] | undefined;
  private isReady = false;
  private queue: WebviewOutgoingMessage[] = [];

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly deps: ChatPanelDeps,
  ) {
    this.runner = deps.runner ?? runProcess;
    this.history = new HistoryStore(() => settings().get<number>("maxHistoryMessages") ?? 10);
    this.session = new ChatSession(this.sessionDeps());
  }

  /** The report of the last run in this window, without internal error objects. */
  public get lastReceipt(): Omit<RunSummary, "failure"> | undefined {
    if (!this.lastSummary) return undefined;
    const receipt = { ...this.lastSummary };
    delete receipt.failure;
    return receipt;
  }

  private get version(): string {
    return (this.context.extension.packageJSON as { version: string }).version;
  }

  /** VS Code calls this when the panel is opened for the first time, and again after it was closed or moved. */
  public resolveWebviewView(view: vscode.WebviewView): void {
    const media = vscode.Uri.joinPath(this.context.extensionUri, "media");
    const uri = (file: string): string => view.webview.asWebviewUri(vscode.Uri.joinPath(media, file)).toString();
    this.view = view;
    view.webview.options = { enableScripts: true, localResourceRoots: [media] };
    view.webview.onDidReceiveMessage((raw: unknown) => this.receive(raw));
    view.onDidDispose(() => {
      // The questions of a run are only in the page, so without it the run cannot go on.
      this.session.cancel();
      this.view = undefined;
      this.isReady = false;
    });
    view.webview.html = buildChatHtml({
      cspSource: view.webview.cspSource,
      styleUri: uri("chat.css"),
      scriptUri: uri("chat.js"),
      nonce: randomBytes(24).toString("base64url"),
    });
  }

  public async show(): Promise<void> {
    await vscode.commands.executeCommand(`${ChatPanel.viewId}.focus`);
  }

  public refresh(): void {
    if (this.isReady) void this.sendSettings();
  }

  /** Starts a run from a command. */
  public async start(text: string, intent: Parameters<ChatSession["start"]>[1]): Promise<void> {
    await this.show();
    return this.session.start(text, intent);
  }

  private sessionDeps(): SessionDeps {
    const { secrets, globalState } = this.context;
    const gateway = () => createGateway(secrets, (text) => this.send({ type: "notice", text }));
    return {
      send: (message) => this.send(message),
      history: this.history,
      getClient: this.deps.createClient ?? (async () => {
        const client = gateway();
        await client.assertReady();
        return client;
      }),
      getOptionalClient: this.deps.createClient ?? (async () => gateway()),
      budgets: () => readConfig().budgets,
      workspaceRoot,
      buildContext: () => this.buildContext(),
      services: () => ({
        runner: this.runner,
        createChain,
        runTests: createTestRunner(this.runner),
        openRegistry: (target) => new RegistryClient({ target, version: this.version }),
        resolveTarget: (signal) =>
          resolveDeployTarget({ settings: readDeploySettings(), runner: this.runner, createChain, cwd: workspaceRoot() ?? "", signal }),
      }),
      cluster: () => readDeploySettings().cluster,
      runCodeAccepted: () => globalState.get<boolean>(RUN_CODE_KEY) === true,
      acceptRunCode: async () => globalState.update(RUN_CODE_KEY, true),
      onSummary: (summary) => {
        this.lastSummary = summary;
        this.deps.logger.info("run", "end", summary.text, { outcome: summary.outcome, durationMs: summary.durationMs });
      },
      onEvent: (event) => {
        if (event.type === "log") this.deps.logger.debug("run", event.step, event.text.trimEnd());
        if (event.type === "step") this.deps.logger.info("run", event.step, `${event.status}: ${event.text}`);
      },
    };
  }

  private buildContext() {
    const root = workspaceRoot();
    if (!root) return { text: "", blocked: [] };
    const active = vscode.window.activeTextEditor?.document.uri;
    const relative = active?.scheme === "file" ? path.relative(root, active.fsPath) : undefined;
    return buildWorkspaceContext(root, relative);
  }

  private async receive(raw: unknown): Promise<void> {
    const parsed = safeParseIncomingWebviewMessage(raw);
    if (!parsed.success) {
      this.deps.logger.warn("panel", "message", "The panel sent an unknown message.");
      return;
    }
    try {
      await this.handle(parsed.data);
    } catch (err: unknown) {
      const message = errorMessage(err);
      this.deps.logger.error("panel", parsed.data.type, message.text, "internal", { detail: message.detail });
      this.send(message);
    }
  }

  private async handle(message: IncomingWebviewMessage): Promise<void> {
    switch (message.type) {
      case "ready":
        this.isReady = true;
        await this.sendSettings();
        for (const queued of this.queue.splice(0)) this.send(queued);
        if (!this.tools) await this.refreshTools();
        return;
      case "ask":
        return this.session.ask(message.text, message.mode);
      case "cancelRun":
        return this.session.cancel();
      case "clearHistory":
        return this.history.clear();
      case "approval":
        return this.session.answer(message.id, message.approved);
      case "viewDiff": {
        const change = this.session.findChange(message.id, message.path);
        if (change) await showDiff(message.id, change);
        return;
      }
      case "insertCode":
        return this.insertCode(message.code);
      case "setProvider":
        await saveProvider(message.provider, message.model);
        await this.context.globalState.update(PROVIDER_CHOSEN_KEY, true);
        return this.sendSettings();
      case "action":
        return this.runAction(message.action);
    }
  }

  private async runAction(action: PanelAction): Promise<void> {
    const command = (id: string, ...args: unknown[]) => vscode.commands.executeCommand(id, ...args);
    switch (action) {
      case "checkTools":
        return this.refreshTools();
      case "setKey":
        await command("solanaPilot.setApiKey", readConfig().provider);
        return this.sendSettings();
      case "startApp":
        return this.startWebApp();
      case "openExplorer": {
        const id = this.lastSummary?.deployed?.programId;
        if (id) await vscode.env.openExternal(vscode.Uri.parse(`https://explorer.solana.com/address/${id}?cluster=devnet`));
        return;
      }
      case "installHelp":
        await vscode.env.openExternal(vscode.Uri.parse("https://www.anchor-lang.com/docs/installation"));
        return;
      case "getSol":
        await vscode.env.openExternal(vscode.Uri.parse("https://faucet.solana.com"));
        return;
      case "openFolder":
        await command("workbench.action.files.openFolder");
        return;
      case "openSettings":
        await command("workbench.action.openSettings", "solanaPilot");
        return;
      case "testConnection":
      case "showLogs":
      case "exportReceipt":
        await command(`solanaPilot.${action}`);
        return;
      case "deploy":
        return this.start("Deploy my program", "deploy");
      case "register":
        return this.start("Register my program", "register");
      case "frontend":
        return this.start("Create a web app for my program", "frontend");
    }
  }

  private async insertCode(code: string): Promise<void> {
    const editor = vscode.window.activeTextEditor ?? vscode.window.visibleTextEditors[0];
    if (!editor) return this.send({ type: "notice", text: "Open a file first. The code goes where your cursor is." });
    await editor.edit((edit) => edit.insert(editor.selection.active, code));
    this.send({ type: "insertCode" });
  }

  /** The commands are fixed text and run where the user can see and stop them. */
  private startWebApp(): void {
    const root = workspaceRoot();
    if (!root) return;
    const terminal = vscode.window.createTerminal({ name: "SolanaPilot web app", cwd: path.join(root, "app") });
    terminal.show();
    terminal.sendText("npm install --ignore-scripts --no-audit --no-fund");
    terminal.sendText("npm run dev");
  }

  public async refreshTools(): Promise<void> {
    this.tools = await checkTools(this.runner, workspaceRoot() ?? this.context.extensionPath);
    await this.sendSettings();
  }

  private async keyState(provider: ProviderId, customUrl: string): Promise<PanelSettings["key"]> {
    if (!PROVIDERS[provider].needsKey) return "not needed";
    return (await getProviderKey(this.context.secrets, provider, customUrl)) ? "saved" : "missing";
  }

  private async sendSettings(): Promise<void> {
    try {
      const config = readConfig();
      const isSet = settings().inspect("provider")?.globalValue !== undefined;
      this.send({
        type: "settings",
        provider: config.provider,
        model: modelFor(config.provider, config),
        providers: (Object.keys(PROVIDERS) as ProviderId[]).map((id) => ({ id, ...PROVIDERS[id] })),
        providerChosen: isSet || this.context.globalState.get<boolean>(PROVIDER_CHOSEN_KEY) === true,
        key: await this.keyState(config.provider, config.customEndpoint.baseUrl),
        tools: this.tools,
        hasFolder: workspaceRoot() !== undefined,
        running: this.session.isRunning,
      });
    } catch (err: unknown) {
      this.send(errorMessage(err));
    }
  }

  private send(message: WebviewOutgoingMessage): void {
    if (this.isReady) void this.view?.webview.postMessage(message);
    else this.queue.push(message);
  }
}
