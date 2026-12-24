/**
 * The Chat Completions API: OpenAI, OpenRouter, and a server the user names.
 * Zero vscode imports allowed.
 */

import { DomainRefusalError, ConfigError } from "../../core/errors";
import { defaultModel, PROVIDERS } from "../models";
import type { LlmClient, LlmRequest, LlmResult } from "../types";
import { callProvider, cutOffError, DEFAULT_MAX_TOKENS, readJson, requireText } from "./http";

export type OpenAiPreset = "openai" | "openrouter" | "custom";

export interface OpenAiCompatibleClientOptions {
  preset: OpenAiPreset;
  apiKey?: string;
  /** Required for "custom". */
  baseUrl?: string;
  isLocal?: boolean;
  defaultModel?: string;
  fetchFn?: typeof fetch;
}

interface ChatResponse {
  choices?: Array<{ message?: { content?: string | null; refusal?: string | null }; finish_reason?: string }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
}

const BASE_URLS: Record<Exclude<OpenAiPreset, "custom">, string> = {
  openai: "https://api.openai.com/v1",
  openrouter: "https://openrouter.ai/api/v1",
};

export class OpenAiCompatibleClient implements LlmClient {
  public readonly id: OpenAiPreset;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly label: string;

  constructor(private readonly options: OpenAiCompatibleClientOptions) {
    this.id = options.preset;
    this.label = PROVIDERS[options.preset].label;
    this.model = options.defaultModel ?? defaultModel(options.preset);
    const baseUrl = options.baseUrl ?? (options.preset === "custom" ? undefined : BASE_URLS[options.preset]);
    if (!baseUrl) throw new ConfigError("The address of the custom server is not set.");
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  public async generate(req: LlmRequest): Promise<LlmResult> {
    const response = await this.call("/chat/completions", req.signal, this.buildBody(req));
    const json = await readJson<ChatResponse>(this.label, response);
    const choice = json.choices?.[0];
    if (choice?.message?.refusal || choice?.finish_reason === "content_filter") {
      throw new DomainRefusalError(`${this.label} declined this request. Change the wording and try again.`);
    }
    if (choice?.finish_reason === "length") throw cutOffError(this.label);
    return {
      text: requireText(this.label, choice?.message?.content),
      provider: this.id,
      model: this.model,
      usage: json.usage && {
        promptTokens: json.usage.prompt_tokens ?? 0,
        completionTokens: json.usage.completion_tokens ?? 0,
        totalTokens: json.usage.total_tokens ?? 0,
      },
    };
  }

  /** OpenRouter lists models without a key, so its key is checked with its own endpoint. */
  public async healthCheck(signal?: AbortSignal): Promise<void> {
    if (this.id === "openrouter") await this.call("/key", signal);
    else if (this.id === "openai") await this.call(`/models/${encodeURIComponent(this.model)}`, signal);
    else await this.call("/models", signal);
  }

  private buildBody(req: LlmRequest): Record<string, unknown> {
    const maxTokens = req.maxTokens ?? DEFAULT_MAX_TOKENS;
    return {
      model: this.model,
      messages: [...(req.system ? [{ role: "system", content: req.system }] : []), ...req.messages],
      ...(req.jsonMode ? { response_format: { type: "json_object" } } : {}),
      // OpenAI's current models take only the new name and reject a custom temperature.
      ...(this.id === "openai" ? { max_completion_tokens: maxTokens } : { max_tokens: maxTokens }),
      ...(this.id !== "openai" && req.temperature !== undefined ? { temperature: req.temperature } : {}),
    };
  }

  private call(path: string, signal?: AbortSignal, body?: unknown): Promise<Response> {
    const key = this.options.apiKey?.trim();
    return callProvider({
      label: this.label,
      model: this.model,
      url: `${this.baseUrl}${path}`,
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json", ...(this.options.preset === "openrouter" ? { "X-Title": "SolanaPilot" } : {}), ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body,
      signal,
      isLocal: this.options.isLocal,
      fetchFn: this.options.fetchFn,
    });
  }
}
