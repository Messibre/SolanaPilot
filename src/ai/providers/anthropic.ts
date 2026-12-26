/**
 * Anthropic Claude through the Messages API.
 * Current models reject `temperature`, so it is never sent.
 * Zero vscode imports allowed.
 */

import { DomainRefusalError } from "../../core/errors";
import { defaultModel, PROVIDERS } from "../models";
import type { LlmClient, LlmMessage, LlmRequest, LlmResult } from "../types";
import { callProvider, cutOffError, DEFAULT_MAX_TOKENS, readJson, requireText } from "./http";

const LABEL = PROVIDERS.anthropic.label;
const API_VERSION = "2023-06-01";

export interface AnthropicClientOptions {
  apiKey: string;
  defaultModel?: string;
  baseUrl?: string;
  isLocal?: boolean;
  fetchFn?: typeof fetch;
}

interface MessagesResponse {
  content?: Array<{ type?: string; text?: string }>;
  stop_reason?: string;
  usage?: { input_tokens?: number; output_tokens?: number };
}

/** The API takes system text in its own field, not as a message. */
export function splitSystem(req: LlmRequest): { system?: string; messages: LlmMessage[] } {
  const parts = [req.system, ...req.messages.filter((m) => m.role === "system").map((m) => m.content)];
  const system = parts.map((p) => p?.trim()).filter(Boolean).join("\n\n");
  return { system: system || undefined, messages: req.messages.filter((m) => m.role !== "system") };
}

export class AnthropicClient implements LlmClient {
  public readonly id = "anthropic" as const;
  private readonly baseUrl: string;
  private readonly model: string;

  constructor(private readonly options: AnthropicClientOptions) {
    this.baseUrl = (options.baseUrl ?? "https://api.anthropic.com").replace(/\/+$/, "");
    this.model = options.defaultModel ?? defaultModel("anthropic");
  }

  public async generate(req: LlmRequest): Promise<LlmResult> {
    const { system, messages } = splitSystem(req);
    const response = await this.call("/v1/messages", req.signal, {
      model: this.model,
      max_tokens: req.maxTokens ?? DEFAULT_MAX_TOKENS,
      messages,
      ...(system ? { system } : {}),
    });
    const json = await readJson<MessagesResponse>(LABEL, response);
    if (json.stop_reason === "refusal") {
      throw new DomainRefusalError(`${LABEL} declined this request. Change the wording and try again.`);
    }
    if (json.stop_reason === "max_tokens") throw cutOffError(LABEL);

    const text = json.content?.filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
    const promptTokens = json.usage?.input_tokens ?? 0;
    const completionTokens = json.usage?.output_tokens ?? 0;
    return {
      text: requireText(LABEL, text),
      provider: this.id,
      model: this.model,
      usage: json.usage && { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens },
    };
  }

  public async healthCheck(signal?: AbortSignal): Promise<void> {
    await this.call(`/v1/models/${encodeURIComponent(this.model)}`, signal);
  }

  private call(path: string, signal?: AbortSignal, body?: unknown): Promise<Response> {
    return callProvider({
      label: LABEL,
      model: this.model,
      url: `${this.baseUrl}${path}`,
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        "anthropic-version": API_VERSION,
        "x-api-key": this.options.apiKey.trim(),
      },
      body,
      signal,
      isLocal: this.options.isLocal,
      fetchFn: this.options.fetchFn,
    });
  }
}
