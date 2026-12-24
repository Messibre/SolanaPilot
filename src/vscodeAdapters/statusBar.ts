/** Shows the current provider and model in the status bar. A click changes them. */

import * as vscode from "vscode";
import { modelFor } from "../ai/createClient";
import { PROVIDERS } from "../ai/models";
import { classify } from "../core/errors";
import { readConfig } from "./settings";

export function createStatusBar(context: vscode.ExtensionContext): vscode.StatusBarItem {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  item.command = "solanaPilot.selectProviderAndModel";
  item.name = "SolanaPilot";
  updateStatusBar(item);
  item.show();
  context.subscriptions.push(item);
  return item;
}

export function updateStatusBar(item: vscode.StatusBarItem): void {
  try {
    const config = readConfig();
    item.text = `SolanaPilot: ${modelFor(config.provider, config)}`;
    item.tooltip = `${PROVIDERS[config.provider].label}. Click to change.`;
  } catch (err: unknown) {
    item.text = "$(warning) SolanaPilot: check settings";
    item.tooltip = classify(err).userMessage;
  }
}
