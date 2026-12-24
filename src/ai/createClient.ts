/**
 * The one place that builds AI provider clients. A client gets the key saved for exactly that
 * provider and nothing else, so a key can never reach another company.
 * Zero vscode imports allowed.
 */

import type { SolanaPilotConfig } from "../core/config";
import { AuthError, ConfigError } from "../core/errors";
import type { ProviderId } from "../core/validation";
import { defaultModel, PROVIDERS } from "./models";
import { AnthropicClient } from "./providers/anthropic";
import { DemoClient } from "./providers/demo";
import { GeminiClient } from "./providers/gemini";
import { OllamaClient } from "./providers/ollama";
import { OpenAiCompatibleClient } from "./providers/openaiCompatible";
import type { LlmClient } from "./types";

/** Returns the key the user saved for this provider, or undefined. Never another provider's key. */
export type KeyLookup = (provider: ProviderId) => Promise<string | undefined>;

export class MissingKeyError extends AuthError {
  constructor(public readonly provider: ProviderId) {
    super(`No API key is saved for ${PROVIDERS[provider].label}. Add one with "SolanaPilot: Set API Key".`);
    this.name = "MissingKeyError";
  }
}

/** The model to use: the user's choice for their own provider, the default for a fallback provider. */
export function modelFor(provider: ProviderId, config: SolanaPilotConfig): string {
  return provider === config.provider && config.model ? config.model : defaultModel(provider);
}

/** Throws MissingKeyError or ConfigError before any network call when the setup is incomplete. */
export async function createClient(provider: ProviderId, config: SolanaPilotConfig, getKey: KeyLookup): Promise<LlmClient> {
  const model = modelFor(provider, config);
  if (provider === "mock") return new DemoClient();
  if (provider === "ollama") {
    return new OllamaClient({ baseUrl: config.ollama.baseUrl, defaultModel: model });
  }

  const apiKey = (await getKey(provider))?.trim();
  if (provider === "custom") {
    if (!config.customEndpoint.baseUrl) {
      throw new ConfigError("Set solanaPilot.customEndpoint.baseUrl to the address of your server first.");
    }
    return new OpenAiCompatibleClient({
      preset: "custom",
      apiKey,
      baseUrl: config.customEndpoint.baseUrl,
      isLocal: config.customEndpoint.isLocal,
      defaultModel: model,
    });
  }
  if (!apiKey) throw new MissingKeyError(provider);
  if (provider === "gemini") return new GeminiClient({ apiKey, defaultModel: model });
  if (provider === "anthropic") return new AnthropicClient({ apiKey, defaultModel: model });
  return new OpenAiCompatibleClient({ preset: provider, apiKey, defaultModel: model });
}
