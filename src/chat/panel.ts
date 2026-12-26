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
import { hasWallet, publicRpcUrl, resolveDeployTarget } from "../deploy/target";
import { runProcess } from "../exec/processRunner";
import { checkTools, type ToolCheck } from "../exec/toolCheck";
import type { ProcessRunner } from "../exec/types";
import { listPrograms } from "../project/project";
import { RegistryClient } from "../registry/client";
import { showDiff } from "../vscodeAdapters/diffView";
import type { KeyCheck } from "../vscodeAdapters/keyCommands";
import { getProviderKey } from "../vscodeAdapters/secretStorage";
import { createGateway, readConfig, readDeploySettings, saveProvider, settings } from "../vscodeAdapters/settings";
import { buildWorkspaceContext } from "../workspace/context";
import { HistoryStore } from "./history";
import { buildChatHtml, STYLES } from "./html";
import { ideaIntent } from "./intent";
import { openLink, runPanelAction } from "./panelActions";
import {
  safeParseIncomingWebviewMessage,
  type IncomingWebviewMessage,
  type PanelSettings,
  type WebviewOutgoingMessage,
} from "./protocol";
import { errorMessage } from "./results";
import { ChatSession, type SessionDeps } from "./session";
import { toolNote, toolUrl, withHelp } from "./toolHelp";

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
  private keyCheck: KeyCheck | undefined;
  private isReady = false;
  private noWallet = false;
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
      styleUris: STYLES.map(uri),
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

  /** The command "Build a Program". */
  public build(idea: string): Promise<void> {
    const root = workspaceRoot();
    return this.start(idea, ideaIntent(idea, root !== undefined && listPrograms(root).length > 0));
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
      network: () => {
        const deploy = readDeploySettings();
        return { cluster: deploy.cluster, rpcUrl: publicRpcUrl(deploy) };
      },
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
        this.keyCheck = undefined;
        await saveProvider(message.provider, message.model);
        await this.context.globalState.update(PROVIDER_CHOSEN_KEY, true);
        return this.sendSettings();
      case "action":
        return runPanelAction(message.action, {
          session: this.session,
          provider: () => readConfig().provider,
          workspaceRoot,
          deployedProgram: () => this.lastSummary?.deployed?.programId,
          start: (text, intent) => this.start(text, intent),
          refreshTools: () => this.refreshTools(),
        });
      case "toolHelp":
        return openLink(toolUrl(message.tool));
    }
  }

  private async insertCode(code: string): Promise<void> {
    const editor = vscode.window.activeTextEditor ?? vscode.window.visibleTextEditors[0];
    if (!editor) return this.send({ type: "notice", text: "Open a file first. The code goes where your cursor is." });
    await editor.edit((edit) => edit.insert(editor.selection.active, code));
    this.send({ type: "insertCode" });
  }

  public async refreshTools(): Promise<ToolCheck[]> {
    this.tools = undefined;
    await this.sendSettings();
    const cwd = workspaceRoot() ?? this.context.extensionPath;
    const tools = await checkTools(this.runner, cwd);
    // Without the Solana CLI nobody can know, and the list of tools already says what is missing.
    this.noWallet = !(await hasWallet(readDeploySettings(), this.runner, cwd).catch(() => true));
    this.tools = tools;
    await this.sendSettings();
    return tools;
  }

  /** The result of a check that the user started, from the panel or from a command. */
  public showKeyCheck(check: KeyCheck | undefined): void {
    if (!check) return;
    this.keyCheck = check;
    this.refresh();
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
        keyProblem: this.keyCheck?.provider === config.provider ? this.keyCheck.problem : undefined,
        tools: this.tools?.map(withHelp),
        toolNote: toolNote(process.platform),
        hasFolder: workspaceRoot() !== undefined,
        noWallet: this.noWallet,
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
