/** Extension entry point: activation and wiring only. */

import * as vscode from "vscode";
import { ChatPanel, workspaceRoot } from "./chat/panel";
import { Logger } from "./core/logger";
import { registerDiffView } from "./vscodeAdapters/diffView";
import { removeApiKey, selectProvider, setApiKey, testConnection } from "./vscodeAdapters/keyCommands";
import { exportRunReceipt, JsonlFileSink, OutputChannelSink } from "./vscodeAdapters/logSinks";
import { createStatusBar, updateStatusBar } from "./vscodeAdapters/statusBar";
import type { ProviderId } from "./core/validation";

async function exportReceipt(panel: ChatPanel): Promise<void> {
  const receipt = panel.lastReceipt;
  if (!receipt) {
    void vscode.window.showInformationMessage("There is no run to save yet. Build a program first.");
    return;
  }
  const file = await exportRunReceipt(receipt, workspaceRoot());
  if (file) void vscode.window.showInformationMessage(`Report saved: ${file}`);
}

export function activate(context: vscode.ExtensionContext): void {
  const channel = vscode.window.createOutputChannel("SolanaPilot");
  const logger = new Logger({ sinks: [new OutputChannelSink(channel), new JsonlFileSink({ storageDir: context.logUri.fsPath })] });
  const statusBar = createStatusBar(context);
  registerDiffView(context);

  const panel = new ChatPanel(context, { logger });
  const commands: Record<string, (...args: unknown[]) => unknown> = {
    openChat: () => panel.show(),
    generateProgram: async () => {
      const idea = await vscode.window.showInputBox({
        title: "Build a Solana program",
        prompt: "Describe it in your own words. You see every file before it is written.",
        placeHolder: "A tip jar where only the owner can take out the money",
        ignoreFocusOut: true,
      });
      if (idea?.trim()) await panel.build(idea.trim());
    },
    deployToDevnet: () => panel.start("Deploy my program", "deploy"),
    registerProgram: () => panel.start("Register my program", "register"),
    generateFrontend: () => panel.start("Create a web app for my program", "frontend"),
    setApiKey: async (provider) => panel.showKeyCheck(await setApiKey(context.secrets, provider as ProviderId | undefined)),
    removeApiKey: () => removeApiKey(context.secrets),
    selectProviderAndModel: () => selectProvider(),
    testConnection: async () => panel.showKeyCheck(await testConnection(context.secrets)),
    checkTools: async () => {
      await panel.show();
      const bad = (await panel.refreshTools()).filter((tool) => !tool.ok);
      const text = bad.length === 0 ? "All tools are installed." : `Needs attention: ${bad.map((tool) => `${tool.name} (${tool.text})`).join(", ")}`;
      void (bad.length === 0 ? vscode.window.showInformationMessage(text) : vscode.window.showWarningMessage(text));
    },
    showLogs: () => channel.show(true),
    exportReceipt: () => exportReceipt(panel),
  };

  context.subscriptions.push(
    channel,
    vscode.window.registerWebviewViewProvider(ChatPanel.viewId, panel, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration("solanaPilot")) return;
      updateStatusBar(statusBar);
      panel.refresh();
    }),
    context.secrets.onDidChange(() => panel.refresh()),
    vscode.workspace.onDidChangeWorkspaceFolders(() => panel.refresh()),
    ...Object.entries(commands).map(([name, run]) => vscode.commands.registerCommand(`solanaPilot.${name}`, run)),
  );
}

export function deactivate(): void {
  // Everything activate() creates is in context.subscriptions and is disposed by VS Code.
}
