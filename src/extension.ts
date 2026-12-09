/**
 * SolanaPilot VS Code Extension activation entry point.
 * Thin: activation and wiring only (<120 lines) per Agent.md §6.
 */

import * as vscode from "vscode";
import {
  createStatusBar,
  updateStatusBar,
  promptSetApiKey,
  promptSelectProviderAndModel,
  testConnection,
  checkPrerequisitesOncePerSession,
  showLogs,
  exportReceiptCommand,
} from "./vscodeAdapters";
import { ChatPanel } from "./chat";
import { generateAndDeploy } from "./programGenerator";
import { generateFrontend } from "./frontendGenerator";
import { getWorkspaceRoot } from "./fileWriter";
import { TerminalRunner } from "./terminalRunner";

async function generateFrontendCommand(): Promise<void> {
  const root = getWorkspaceRoot();
  if (!root) {
    void vscode.window.showErrorMessage("Open a workspace folder first");
    return;
  }
  await generateFrontend(root);
}

async function deployToDevnetCommand(): Promise<void> {
  const root = getWorkspaceRoot();
  if (!root) {
    void vscode.window.showErrorMessage("Open a workspace folder first");
    return;
  }
  await TerminalRunner.getInstance().runDeploy(root);
}

export function activate(context: vscode.ExtensionContext): void {
  const statusBar = createStatusBar(context);
  const logChannel = vscode.window.createOutputChannel("SolanaPilot");
  context.subscriptions.push(logChannel);

  // Run prerequisite and first-run checks once per session in background
  void checkPrerequisitesOncePerSession(context);

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("solanaPilot")) {
        updateStatusBar(statusBar);
      }
    })
  );

  // Every command contributed in package.json is registered here (T-094); legacy ids share handlers.
  context.subscriptions.push(
    vscode.commands.registerCommand("solanaPilot.setApiKey", () => promptSetApiKey(context)),
    vscode.commands.registerCommand("solanaCopilot.setApiKey", () => promptSetApiKey(context)),
    vscode.commands.registerCommand("solanaPilot.selectProviderAndModel", () =>
      promptSelectProviderAndModel(context, statusBar)
    ),
    vscode.commands.registerCommand("solanaPilot.testConnection", () => testConnection(context)),
    vscode.commands.registerCommand("solanaPilot.showLogs", () => showLogs(logChannel)),
    vscode.commands.registerCommand("solanaPilot.exportReceipt", () => exportReceiptCommand()),
    vscode.commands.registerCommand("solanaPilot.openChat", () => ChatPanel.createOrShow(context)),
    vscode.commands.registerCommand("solanaCopilot.openChat", () => ChatPanel.createOrShow(context)),
    vscode.commands.registerCommand("solanaPilot.generateProgram", () => generateAndDeploy(context)),
    vscode.commands.registerCommand("solanaCopilot.generateProgram", () => generateAndDeploy(context)),
    vscode.commands.registerCommand("solanaPilot.generateFrontend", generateFrontendCommand),
    vscode.commands.registerCommand("solanaCopilot.generateFrontend", generateFrontendCommand),
    vscode.commands.registerCommand("solanaPilot.deployToDevnet", deployToDevnetCommand),
    vscode.commands.registerCommand("solanaCopilot.deployToDevnet", deployToDevnetCommand)
  );
}

export function deactivate(): void {
  // Everything activate() creates is in context.subscriptions and is disposed by VS Code.
}
