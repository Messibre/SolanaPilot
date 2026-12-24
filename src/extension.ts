/** Extension entry point: activation and wiring only. */

import * as vscode from "vscode";
import { ChatPanel, workspaceRoot } from "./chat/panel";
import { Logger } from "./core/logger";
import { registerDiffView } from "./vscodeAdapters/diffView";
import { removeApiKey, selectProvider, setApiKey, testConnection } from "./vscodeAdapters/keyCommands";
import { exportRunReceipt, JsonlFileSink, OutputChannelSink } from "./vscodeAdapters/logSinks";
import { createStatusBar, updateStatusBar } from "./vscodeAdapters/statusBar";
import type { ProviderId } from "./core/validation";

async function exportReceipt(): Promise<void> {
  const receipt = ChatPanel.lastReceipt;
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

  const openPanel = (): ChatPanel => ChatPanel.createOrShow(context, { logger });
  const commands: Record<string, (...args: unknown[]) => unknown> = {
    openChat: () => void openPanel(),
    generateProgram: async () => {
      const idea = await vscode.window.showInputBox({
        title: "Build a Solana program",
        prompt: "Describe it in your own words. You see every file before it is written.",
        placeHolder: "A tip jar where only the owner can take out the money",
        ignoreFocusOut: true,
      });
      if (idea?.trim()) await openPanel().start(idea.trim(), "create");
    },
    deployToDevnet: () => openPanel().start("Deploy my program", "deploy"),
    registerProgram: () => openPanel().start("Register my program", "register"),
    generateFrontend: () => openPanel().start("Create a web app for my program", "frontend"),
    setApiKey: (provider) => setApiKey(context.secrets, provider as ProviderId | undefined),
    removeApiKey: () => removeApiKey(context.secrets),
    selectProviderAndModel: () => selectProvider(),
    testConnection: () => testConnection(context.secrets),
    checkTools: () => openPanel().refreshTools(),
    showLogs: () => channel.show(true),
    exportReceipt,
  };

  context.subscriptions.push(
    channel,
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration("solanaPilot")) return;
      updateStatusBar(statusBar);
      ChatPanel.refresh();
    }),
    context.secrets.onDidChange(() => ChatPanel.refresh()),
    vscode.workspace.onDidChangeWorkspaceFolders(() => ChatPanel.refresh()),
    ...Object.entries(commands).map(([name, run]) => vscode.commands.registerCommand(`solanaPilot.${name}`, run)),
  );
}

export function deactivate(): void {
  // Everything activate() creates is in context.subscriptions and is disposed by VS Code.
}
