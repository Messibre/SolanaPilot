/**
 * API keys in VS Code's SecretStorage, one slot for each provider. A key for a custom server is
 * tied to that server's address, so changing the address never sends the key somewhere else.
 */

import type * as vscode from "vscode";
import type { ProviderId } from "../core/validation";

/** Key beginnings that identify their company. Longer ones first: "sk-" alone is OpenAI's. */
const KEY_OWNERS: Array<[string, ProviderId]> = [
  ["sk-ant-", "anthropic"],
  ["sk-or-", "openrouter"],
  ["AIza", "gemini"],
  ["AQ.", "gemini"],
];

type Secrets = Pick<vscode.SecretStorage, "get" | "store" | "delete">;

function ownerOf(key: string): ProviderId | undefined {
  return KEY_OWNERS.find(([prefix]) => key.startsWith(prefix))?.[1];
}

/** The name of the storage slot. Throws a TypeError when a custom address is not a URL. */
export function secretName(provider: ProviderId, customBaseUrl = ""): string {
  const suffix = provider === "custom" ? `:${new URL(customBaseUrl).origin}` : "";
  return `solanaPilot.key.${provider}${suffix}`;
}

/** Returns what is wrong with a key, or undefined. Catches a key pasted for the wrong company. */
export function validateKeyForProvider(provider: ProviderId, value: string): string | undefined {
  const key = value.trim();
  if (!key) return "Paste a key first.";
  if (/\s/.test(key)) return "A key has no spaces or line breaks. Copy it again.";
  const owner = ownerOf(key);
  if (owner && owner !== provider && provider !== "custom") return `This looks like a key for ${owner}, not for ${provider}.`;
  if (key.length < 20 && provider !== "custom") return "This key is too short. Copy all of it.";
  return undefined;
}

export async function storeProviderKey(secrets: Secrets, provider: ProviderId, key: string, customBaseUrl?: string): Promise<void> {
  await secrets.store(secretName(provider, customBaseUrl), key.trim());
}

export async function deleteProviderKey(secrets: Secrets, provider: ProviderId, customBaseUrl?: string): Promise<void> {
  await secrets.delete(secretName(provider, customBaseUrl));
  if (provider === "gemini") await secrets.delete("solanaPilot.geminiApiKey");
}

/** The key saved for exactly this provider, or undefined. */
export async function getProviderKey(secrets: Secrets, provider: ProviderId, customBaseUrl?: string): Promise<string | undefined> {
  if (provider === "custom" && !customBaseUrl) return undefined;
  // Version 1.0.0 saved the Gemini key under a second name.
  const saved = (await secrets.get(secretName(provider, customBaseUrl))) ??
    (provider === "gemini" ? await secrets.get("solanaPilot.geminiApiKey") : undefined);
  if (!saved) return undefined;
  // Version 1.0.0 kept OpenAI and OpenRouter keys in one slot. Never send one company's key to another.
  const owner = ownerOf(saved);
  return owner && owner !== provider && provider !== "custom" ? undefined : saved;
}
