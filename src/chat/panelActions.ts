/** What the buttons of the panel do outside of it. Addresses and commands are fixed here, never taken from the page. */

import * as path from "node:path";
import * as vscode from "vscode";
import { PROVIDERS } from "../ai/models";
import type { ProviderId } from "../core/validation";
import type { PanelAction } from "./protocol";
import type { ChatSession } from "./session";

export interface PanelActionContext {
  session: ChatSession;
  provider(): ProviderId;
  workspaceRoot(): string | undefined;
  /** The program the last run deployed. */
  deployedProgram(): string | undefined;
  start: ChatSession["start"];
  refreshTools(): Promise<unknown>;
}

const command = (id: string, ...args: unknown[]): Thenable<unknown> => vscode.commands.executeCommand(id, ...args);

export async function openLink(url: string): Promise<void> {
  await vscode.env.openExternal(vscode.Uri.parse(url));
}

export async function runPanelAction(action: PanelAction, context: PanelActionContext): Promise<void> {
  switch (action) {
    case "checkTools":
      await context.refreshTools();
      return;
    case "setKey":
      await command("solanaPilot.setApiKey", context.provider());
      return;
    case "chooseAi":
      await command("solanaPilot.selectProviderAndModel");
      return;
    case "getKey": {
      const { keyUrl } = PROVIDERS[context.provider()];
      return keyUrl ? openLink(keyUrl) : undefined;
    }
    case "startApp":
      return startWebApp(context.workspaceRoot());
    case "openExplorer": {
      const id = context.deployedProgram();
      return id ? openLink(`https://explorer.solana.com/address/${id}?cluster=devnet`) : undefined;
    }
    case "installHelp":
      return openLink("https://www.anchor-lang.com/docs/installation");
    case "getSol":
      return openLink("https://faucet.solana.com");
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
      return context.start("Deploy my program", "deploy");
    case "register":
      return context.start("Register my program", "register");
    case "frontend":
      return context.start("Create a web app for my program", "frontend");
    case "retry":
      return context.session.retry();
    case "fixBuild":
      return context.session.fixBuild();
  }
}

/** The commands are fixed text and run where the user can see and stop them. */
function startWebApp(root: string | undefined): void {
  if (!root) return;
  const terminal = vscode.window.createTerminal({ name: "SolanaPilot web app", cwd: path.join(root, "app") });
  terminal.show();
  terminal.sendText("npm install --ignore-scripts --no-audit --no-fund");
  terminal.sendText("npm run dev");
}
