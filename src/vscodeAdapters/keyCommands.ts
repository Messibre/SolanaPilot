/** Commands for choosing the AI provider, saving its key and testing it. */

import * as vscode from "vscode";
import { PROVIDERS } from "../ai/models";
import { classify } from "../core/errors";
import type { ProviderId } from "../core/validation";
import { redactString } from "../security/redact";
import { deleteProviderKey, getProviderKey, storeProviderKey, validateKeyForProvider } from "./secretStorage";
import { createProviderClient, readConfig, saveProvider } from "./settings";

const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];

export async function selectProvider(): Promise<void> {
  const provider = await vscode.window.showQuickPick(
    PROVIDER_IDS.map((id) => ({ label: PROVIDERS[id].label, id })),
    { placeHolder: "Which AI should SolanaPilot use?" },
  );
  if (!provider) return;
  const other = "Another model";
  const picked = await vscode.window.showQuickPick([...PROVIDERS[provider.id].models, other], { placeHolder: `Model from ${provider.label}` });
  if (!picked) return;
  const model = picked === other ? await vscode.window.showInputBox({ prompt: "The exact model name", ignoreFocusOut: true }) : picked;
  if (!model?.trim()) return;
  await saveProvider(provider.id, model.trim());
}

/** Asks for a key, saves it, and checks it with the provider. Returns false when the user stopped. */
export async function setApiKey(secrets: vscode.SecretStorage, initial?: ProviderId): Promise<boolean> {
  const config = readConfig();
  let provider = initial;
  if (!provider) {
    const choices = PROVIDER_IDS.filter((id) => PROVIDERS[id].needsKey || id === "custom");
    const picked = await vscode.window.showQuickPick(choices.map((id) => ({ label: PROVIDERS[id].label, id })), { placeHolder: "Whose key do you want to save?" });
    provider = picked?.id;
  }
  if (!provider) return false;
  const info = PROVIDERS[provider];
  if (provider === "custom" && !config.customEndpoint.baseUrl) {
    void vscode.window.showErrorMessage("Set solanaPilot.customEndpoint.baseUrl to the address of your server first.");
    return false;
  }
  const chosen = provider;
  const key = await vscode.window.showInputBox({
    title: `API key for ${info.label}`,
    prompt: info.keyUrl ? `Create one at ${info.keyUrl}. It is stored in your system's secret storage.` : "It is stored in your system's secret storage.",
    password: true,
    ignoreFocusOut: true,
    validateInput: (value) => validateKeyForProvider(chosen, value),
  });
  if (!key) return false;
  await storeProviderKey(secrets, chosen, key, config.customEndpoint.baseUrl);
  await testConnection(secrets, chosen);
  return true;
}

export async function removeApiKey(secrets: vscode.SecretStorage): Promise<void> {
  const config = readConfig();
  const saved: ProviderId[] = [];
  for (const id of PROVIDER_IDS) if (await getProviderKey(secrets, id, config.customEndpoint.baseUrl)) saved.push(id);
  if (saved.length === 0) return void vscode.window.showInformationMessage("No API key is saved.");
  const picked = await vscode.window.showQuickPick(saved.map((id) => ({ label: PROVIDERS[id].label, id })), { placeHolder: "Which key do you want to remove?" });
  if (!picked) return;
  await deleteProviderKey(secrets, picked.id, config.customEndpoint.baseUrl);
  void vscode.window.showInformationMessage(`The key for ${picked.label} is removed.`);
}

/** Checks key, address and model with the provider. Sends no code. */
export async function testConnection(secrets: vscode.SecretStorage, wanted?: ProviderId): Promise<boolean> {
  try {
    const config = readConfig();
    const provider = wanted ?? config.provider;
    const client = await createProviderClient(secrets, provider, config);
    await client.healthCheck(AbortSignal.timeout(20_000));
    const label = PROVIDERS[provider].label;
    void vscode.window.showInformationMessage(provider === "mock" ? "The demo needs no connection." : `${label} accepted the key and the model.`);
    return true;
  } catch (err: unknown) {
    const answer = await vscode.window.showErrorMessage(redactString(classify(err).userMessage), "Set API Key", "Open Settings");
    if (answer === "Set API Key") await vscode.commands.executeCommand("solanaPilot.setApiKey");
    if (answer === "Open Settings") await vscode.commands.executeCommand("workbench.action.openSettings", "solanaPilot");
    return false;
  }
}
