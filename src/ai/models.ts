/**
 * Every provider and model name SolanaPilot knows. To update a model, edit this file only: the
 * settings, the panel's lists and the defaults all read it.
 *
 * Checked 2026-12-24 against each provider's model list:
 *   Gemini      https://ai.google.dev/gemini-api/docs/models
 *   Anthropic   https://platform.claude.com/docs/en/about-claude/models/overview
 *   OpenAI      https://developers.openai.com/api/docs/models
 *   OpenRouter  https://openrouter.ai/models
 *   Ollama      https://ollama.com/library
 * Zero vscode imports allowed.
 */

import type { ProviderId } from "../core/validation";

export interface ProviderInfo {
  readonly label: string;
  /** Where the user creates a key; undefined when no key is needed. */
  readonly keyUrl?: string;
  readonly needsKey: boolean;
  /** The first model is the default. Any other model name can be typed in the settings. */
  readonly models: readonly [string, ...string[]];
}

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  gemini: {
    label: "Google Gemini",
    keyUrl: "https://aistudio.google.com/apikey",
    needsKey: true,
    models: ["gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-3.1-pro-preview"],
  },
  anthropic: {
    label: "Anthropic Claude",
    keyUrl: "https://platform.claude.com/settings/keys",
    needsKey: true,
    models: ["claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5"],
  },
  openai: {
    label: "OpenAI",
    keyUrl: "https://platform.openai.com/api-keys",
    needsKey: true,
    models: ["gpt-6.2-sol", "gpt-6.3-astra", "gpt-6-luna"],
  },
  openrouter: {
    label: "OpenRouter",
    keyUrl: "https://openrouter.ai/settings/keys",
    needsKey: true,
    models: ["anthropic/claude-opus-5.6", "anthropic/claude-sonnet-5.6", "openai/gpt-6.2-sol", "google/gemini-3.8-flash"],
  },
  ollama: {
    label: "Ollama (on your computer)",
    needsKey: false,
    models: ["qwen3-coder:30b", "qwen2.5-coder:7b"],
  },
  custom: {
    label: "Custom OpenAI-compatible server",
    needsKey: false,
    models: ["default"],
  },
  mock: {
    label: "Demo (no AI, fixed example)",
    needsKey: false,
    models: ["demo"],
  },
};

export function defaultModel(provider: ProviderId): string {
  return PROVIDERS[provider].models[0];
}
