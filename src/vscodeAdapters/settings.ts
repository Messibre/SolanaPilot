/** Reads the solanaPilot.* settings into the validated configuration the rest of the code uses. */

import * as vscode from "vscode";
import { createClient } from "../ai/createClient";
import { LlmGateway } from "../ai/gateway";
import { defaultModel, PROVIDERS } from "../ai/models";
import type { LlmClient } from "../ai/types";
import { loadConfig, type SolanaPilotConfig } from "../core/config";
import type { ProviderId } from "../core/validation";
import type { DeploySettings } from "../deploy/types";
import { getProviderKey } from "./secretStorage";

export function settings(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration("solanaPilot");
}

/** Version 1.0.0 called OpenAI "openaiCompatible". */
function currentName(provider: unknown): unknown {
  return provider === "openaiCompatible" ? "openai" : provider;
}

export function readConfig(): SolanaPilotConfig {
  const get = <T>(key: string): T | undefined => settings().get<T>(key);
  return loadConfig({
    provider: currentName(get("provider")),
    model: get("model"),
    fallbackOrder: get<unknown[]>("fallbackOrder")?.map(currentName),
    timeouts: { requestMs: get("timeouts.requestMs"), ollamaMs: get("timeouts.ollamaMs") },
    retries: { maxRetries: get("retries.maxRetries") },
    budgets: { maxSteps: get("budgets.maxSteps"), maxTokens: get("budgets.maxTokens") },
    ollama: { baseUrl: get("ollama.baseUrl") },
    customEndpoint: { baseUrl: get("customEndpoint.baseUrl"), isLocal: get("customEndpoint.isLocal") },
    maxHistoryMessages: get("maxHistoryMessages"),
  });
}

export function readDeploySettings(): DeploySettings {
  const get = (key: string): string => settings().get<string>(key) ?? "";
  return {
    cluster: get("deploy.cluster") === "localnet" ? "localnet" : "devnet",
    rpcUrl: get("deploy.rpcUrl"),
    walletPath: get("deploy.walletPath"),
  };
}

export async function saveProvider(provider: ProviderId, model: string): Promise<void> {
  const target = vscode.ConfigurationTarget.Global;
  await settings().update("provider", provider, target);
  await settings().update("model", model === defaultModel(provider) ? "" : model, target);
}

export function createProviderClient(secrets: vscode.SecretStorage, provider: ProviderId, config: SolanaPilotConfig): Promise<LlmClient> {
  return createClient(provider, config, (id) => getProviderKey(secrets, id, config.customEndpoint.baseUrl));
}

/** The user's provider with retries, timeouts and the fallbacks they chose. */
export function createGateway(secrets: vscode.SecretStorage, onFallback: (text: string) => void): LlmGateway {
  const config = readConfig();
  return new LlmGateway({
    config,
    createClient: (id) => createProviderClient(secrets, id, config),
    onFallback: (from, to) => onFallback(`${PROVIDERS[from].label} failed. Your request now goes to ${PROVIDERS[to].label}, as you set in solanaPilot.fallbackOrder.`),
  });
}
