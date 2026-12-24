/**
 * Ollama: a model on the user's own computer. The answer is streamed, because Node drops a request
 * that sends no data for five minutes and a local model can need longer than that.
 * Zero vscode imports allowed.
 */

import { ConfigError, ParseFailureError, SolanaPilotError } from "../../core/errors";
import { redactString } from "../../security/redact";
import { defaultModel, PROVIDERS } from "../models";
import type { LlmClient, LlmRequest, LlmResult } from "../types";
import { callProvider, cutOffError, readJson, requireText, toProviderError } from "./http";

const LABEL = PROVIDERS.ollama.label;
/** Ollama's own default window is too small for a program and silently cuts the prompt. */
const CONTEXT_TOKENS = 32768;

export interface OllamaClientOptions {
  baseUrl?: string;
  isLocal?: boolean;
  defaultModel?: string;
  fetchFn?: typeof fetch;
}

interface ChatChunk {
  message?: { content?: string };
  done_reason?: string;
  error?: string;
  prompt_eval_count?: number;
  eval_count?: number;
}

function isLoopback(address: string): boolean {
  try {
    return ["127.0.0.1", "localhost", "[::1]"].includes(new URL(address).hostname.toLowerCase());
  } catch {
    return false;
  }
}

export class OllamaClient implements LlmClient {
  public readonly id = "ollama" as const;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly isLocal: boolean;

  constructor(private readonly options: OllamaClientOptions = {}) {
    this.baseUrl = (options.baseUrl || "http://127.0.0.1:11434").replace(/\/+$/, "");
    this.model = options.defaultModel ?? defaultModel("ollama");
    this.isLocal = options.isLocal ?? isLoopback(this.baseUrl);
  }

  public async generate(req: LlmRequest): Promise<LlmResult> {
    const response = await this.call("/api/chat", req.signal, {
      model: this.model,
      messages: [...(req.system ? [{ role: "system", content: req.system }] : []), ...req.messages],
      stream: true,
      ...(req.jsonMode ? { format: "json" } : {}),
      options: {
        num_ctx: CONTEXT_TOKENS,
        ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
        ...(req.maxTokens !== undefined ? { num_predict: req.maxTokens } : {}),
      },
    });

    const { text, last } = await this.readStream(response);
    if (last.done_reason === "length") throw cutOffError(LABEL);
    const promptTokens = last.prompt_eval_count ?? 0;
    const completionTokens = last.eval_count ?? 0;
    return {
      text: requireText(LABEL, text),
      provider: this.id,
      model: this.model,
      usage: { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens },
    };
  }

  public async listModels(signal?: AbortSignal): Promise<string[]> {
    const response = await this.call("/api/tags", signal);
    const json = await readJson<{ models?: Array<{ name?: string }> }>(LABEL, response);
    return (json.models ?? []).map((m) => m.name ?? "").filter(Boolean);
  }

  public async healthCheck(signal?: AbortSignal): Promise<void> {
    const installed = await this.listModels(signal);
    const wanted = this.model.includes(":") ? this.model : `${this.model}:latest`;
    if (!installed.includes(wanted)) {
      throw new ConfigError(`Ollama model "${this.model}" is not installed. Run: ollama pull ${this.model}`);
    }
  }

  /** One JSON object per line; the last one carries the token counts. */
  private async readStream(response: Response): Promise<{ text: string; last: ChatChunk }> {
    let text = "";
    let last: ChatChunk = {};
    let raw: string;
    try {
      raw = await response.text();
    } catch (err: unknown) {
      throw toProviderError(LABEL, err);
    }
    for (const line of raw.split("\n")) {
      if (!line.trim()) continue;
      try {
        last = JSON.parse(line) as ChatChunk;
      } catch (err: unknown) {
        throw new ParseFailureError(`${LABEL} sent an answer that is not JSON.`, err);
      }
      if (last.error) throw new ParseFailureError(`${LABEL} stopped: ${redactString(last.error).slice(0, 300)}`);
      text += last.message?.content ?? "";
    }
    return { text, last };
  }

  private async call(path: string, signal?: AbortSignal, body?: unknown): Promise<Response> {
    if (!this.isLocal) {
      throw new ConfigError(
        `The Ollama address "${this.baseUrl}" is not on this computer. For a remote server, use the custom provider.`,
      );
    }
    try {
      return await callProvider({
        label: LABEL,
        model: this.model,
        url: `${this.baseUrl}${path}`,
        method: body === undefined ? "GET" : "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal,
        isLocal: true,
        fetchFn: this.options.fetchFn,
      });
    } catch (err: unknown) {
      throw this.explain(err);
    }
  }

  private explain(err: unknown): SolanaPilotError {
    const error = toProviderError(LABEL, err);
    if (error.category === "config" && /does not know the model/.test(error.userMessage)) {
      return new ConfigError(`Ollama model "${this.model}" is not installed. Run: ollama pull ${this.model}`, err);
    }
    if (/Could not reach/.test(error.userMessage)) {
      return new ConfigError(`Ollama is not running at ${this.baseUrl}. Start it with: ollama serve`, err);
    }
    return error;
  }
}
