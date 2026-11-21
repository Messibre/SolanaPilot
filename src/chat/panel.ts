import * as path from "path";
import * as vscode from "vscode";
import { buildWorkspaceContext } from "../contextBuilder";
import { handleChatMessage } from "./handlers/ask";
import { handleShowDraft } from "./handlers/draft";
import { handleInsertCode } from "./handlers/insertCode";
import { PreviewManager } from "./handlers/preview";
import { HistoryStore } from "./history";
import { buildChatHtml } from "./html";
import {
  safeParseIncomingWebviewMessage,
  type ProviderId,
  type WebviewOutgoingMessage,
} from "./protocol";

export class ChatPanel {
  private panel: vscode.WebviewPanel;
  private readonly history: HistoryStore;
  private readonly previewManager = new PreviewManager();
  private static instance: ChatPanel | undefined;
  /** Incremented per run and on cancel: results of a cancelled run are dropped, not shown. */
  private runToken = 0;
  private runInFlight = false;

  private constructor(private readonly context: vscode.ExtensionContext) {
    this.history = new HistoryStore(() => {
      const config = vscode.workspace.getConfiguration("solanaPilot");
      return config.get<number>("maxHistoryMessages", 10);
    });

    const mediaUri = context.extensionUri
      ? vscode.Uri.joinPath(context.extensionUri, "media")
      : vscode.Uri.file(path.join(context.extensionPath, "media"));

    this.panel = vscode.window.createWebviewPanel(
      "solanaCopilot",
      "SolanaPilot",
      vscode.ViewColumn.Beside,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [mediaUri],
      },
    );

    const nonce = this.createNonce();
    const styleUri = this.panel.webview
      .asWebviewUri(
        vscode.Uri.joinPath(context.extensionUri, "media", "chat.css"),
      )
      .toString();
    const scriptUri = this.panel.webview
      .asWebviewUri(
        vscode.Uri.joinPath(context.extensionUri, "media", "chat.js"),
      )
      .toString();
    this.panel.webview.html = buildChatHtml({
      cspSource: this.panel.webview.cspSource,
      styleUri,
      scriptUri,
      nonce,
    });

    this.setupMessageHandler();

    this.panel.onDidDispose(() => {
      ChatPanel.instance = undefined;
    });
  }

  public static createOrShow(context: vscode.ExtensionContext): ChatPanel {
    if (ChatPanel.instance) {
      ChatPanel.instance.panel.reveal(vscode.ViewColumn.Beside);
      return ChatPanel.instance;
    }

    ChatPanel.instance = new ChatPanel(context);
    return ChatPanel.instance;
  }

  private setupMessageHandler(): void {
    this.panel.webview.onDidReceiveMessage(async (rawMessage: unknown) => {
      try {
        const parseResult = safeParseIncomingWebviewMessage(rawMessage);
        if (!parseResult.success) {
          const issueMsg = parseResult.error.issues
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; ");
          this.sendToWebview({
            type: "error",
            text: `Invalid message payload: ${issueMsg}`,
          });
          return;
        }

        const message = parseResult.data;
        const sendMessage = (msg: WebviewOutgoingMessage) =>
          this.sendToWebview(msg);
        const runMessenger = () => {
          const token = ++this.runToken;
          this.runInFlight = true;
          let failed = false;
          const send = (msg: WebviewOutgoingMessage) => {
            if (token !== this.runToken) return; // run was cancelled: drop late results
            if (msg.type === "error") failed = true;
            this.sendToWebview(msg);
          };
          const finish = () => {
            if (token !== this.runToken) return;
            this.runInFlight = false;
            this.sendToWebview({ type: "runEnded", outcome: failed ? "failed" : "done" });
          };
          return { send, finish };
        };
        const buildContext = () => this.buildChatContext();
        const createNonce = () => this.createNonce();

        switch (message.type) {
          case "ready":
            this.sendSettings();
            break;
          case "setProvider":
            await this.setProvider(message.provider, message.model);
            break;
          case "cancelRun":
            this.cancelRun();
            break;
          case "ask":
          case "rerun": {
            const run = runMessenger();
            await handleChatMessage(
              message.text,
              message.mode,
              message.type === "ask",
              this.history,
              this.previewManager,
              buildContext,
              createNonce,
              run.send,
            );
            run.finish();
            break;
          }
          case "showDraft":
            await handleShowDraft(
              message.text,
              this.history,
              buildContext,
              sendMessage,
            );
            break;
          case "insertCode":
            await handleInsertCode(message.code, sendMessage);
            break;
          case "workspacePreviewChoice":
            await this.previewManager.handleChoice(
              message.previewId,
              message.choice,
              sendMessage,
            );
            break;
          case "workspacePreviewDiff":
            await this.previewManager.handleDiff(message.previewId);
            break;
          case "clearHistory":
            this.history.clear();
            break;
        }
      } catch (error) {
        console.error("[SolanaPilot] Error handling message:", error);
        const errorMessage =
          error instanceof Error ? error.message : String(error);
        this.sendToWebview({ type: "error", text: errorMessage });
      }
    });
  }

  private createNonce(): string {
    const chars =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    let nonce = "";
    for (let index = 0; index < 32; index++) {
      nonce += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return nonce;
  }

  private async buildChatContext(): Promise<string> {
    const workspaceContext = await buildWorkspaceContext();
    const historyString = this.history.formatForPrompt();

    if (!workspaceContext) {
      return `## Recent Conversation:\n${historyString}`;
    }

    return `## Recent Conversation:\n${historyString}\n\n## Workspace Context:\n${workspaceContext}`;
  }

  private sendSettings(): void {
    const config = vscode.workspace.getConfiguration("solanaPilot");
    this.sendToWebview({
      type: "settings",
      provider: config.get<ProviderId>("provider", "gemini"),
      model: config.get<string>("model", ""),
    });
  }

  /** The provider/model dropdowns write the real solanaPilot.* settings (user scope). */
  private async setProvider(provider: ProviderId, model: string): Promise<void> {
    const config = vscode.workspace.getConfiguration("solanaPilot");
    await config.update("provider", provider, vscode.ConfigurationTarget.Global);
    await config.update("model", model, vscode.ConfigurationTarget.Global);
    this.sendSettings();
  }

  /**
   * Cancels the current run from the user's point of view: a pending file preview is cancelled and any
   * later result of the in-flight AI call is discarded (the provider request itself is not aborted).
   */
  private cancelRun(): void {
    if (!this.runInFlight) return;
    this.runToken++;
    this.runInFlight = false;
    this.previewManager.cancelPending();
    this.sendToWebview({ type: "runEnded", outcome: "cancelled", text: "Run cancelled." });
  }

  private sendToWebview(message: WebviewOutgoingMessage): void {
    void this.panel.webview.postMessage(message);
  }
}

