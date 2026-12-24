/**
 * Google Gemini through the official @google/genai SDK. The SDK sends the key in its own header,
 * which a plain fetch would repeat after a redirect to another site, so it gets the guarded fetch.
 * Zero vscode imports allowed.
 */

import { AuthError, DomainRefusalError, SolanaPilotError } from "../../core/errors";
import { guardedFetch } from "../../security/urlGuard";
import { defaultModel, PROVIDERS } from "../models";
import type { LlmClient, LlmRequest, LlmResult } from "../types";
import { splitSystem } from "./anthropic";
import { cutOffError, DEFAULT_MAX_TOKENS, httpError, requireText, toProviderError } from "./http";

const LABEL = PROVIDERS.gemini.label;
const REFUSED = new Set(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "RECITATION", "SPII"]);

/** Loaded on first use: the SDK is an ES module and slows down the start of the extension. */
async function loadSdk() {
  return (await import("@google/genai")).GoogleGenAI;
}
type Sdk = InstanceType<Awaited<ReturnType<typeof loadSdk>>>;

export interface GeminiClientOptions {
  apiKey: string;
  defaultModel?: string;
  fetchFn?: typeof fetch;
}

export class GeminiClient implements LlmClient {
  public readonly id = "gemini" as const;
  private readonly model: string;
  private sdk?: Sdk;

  constructor(private readonly options: GeminiClientOptions) {
    if (!options.apiKey?.trim()) throw new AuthError("The Gemini API key is missing or empty.");
    this.model = options.defaultModel ?? defaultModel("gemini");
  }

  public async generate(req: LlmRequest): Promise<LlmResult> {
    const { system, messages } = splitSystem(req);
    try {
      const sdk = await this.getSdk();
      const response = await sdk.models.generateContent({
        model: this.model,
        contents: messages.map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.content }],
        })),
        config: {
          systemInstruction: system,
          responseMimeType: req.jsonMode ? "application/json" : undefined,
          temperature: req.temperature,
          maxOutputTokens: req.maxTokens ?? DEFAULT_MAX_TOKENS,
          abortSignal: req.signal,
        },
      });

      const finishReason = String(response.candidates?.[0]?.finishReason ?? "");
      if (response.promptFeedback?.blockReason || REFUSED.has(finishReason)) {
        throw new DomainRefusalError(`${LABEL} declined this request. Change the wording and try again.`);
      }
      if (finishReason === "MAX_TOKENS") throw cutOffError(LABEL);
      const usage = response.usageMetadata;
      return {
        text: requireText(LABEL, response.text),
        provider: this.id,
        model: this.model,
        usage: usage && {
          promptTokens: usage.promptTokenCount ?? 0,
          completionTokens: usage.candidatesTokenCount ?? 0,
          totalTokens: usage.totalTokenCount ?? 0,
        },
      };
    } catch (err: unknown) {
      throw this.mapError(err);
    }
  }

  public async healthCheck(signal?: AbortSignal): Promise<void> {
    try {
      const sdk = await this.getSdk();
      await sdk.models.get({ model: this.model, config: { abortSignal: signal } });
    } catch (err: unknown) {
      throw this.mapError(err);
    }
  }

  private async getSdk(): Promise<Sdk> {
    if (!this.sdk) {
      const GoogleGenAI = await loadSdk();
      const fetchFn = this.options.fetchFn;
      const guarded = ((input: string | URL | Request, init?: RequestInit) =>
        guardedFetch(input, init, { fetchFn })) as typeof fetch;
      this.sdk = new GoogleGenAI({ apiKey: this.options.apiKey.trim(), httpOptions: { fetch: guarded } });
    }
    return this.sdk;
  }

  private mapError(err: unknown): SolanaPilotError {
    if (err instanceof SolanaPilotError) return err;
    const status = (err as { status?: number })?.status;
    const message = String((err as Error)?.message ?? err);
    // Google answers a wrong key with 400, not 401.
    if (/API_KEY_INVALID|UNAUTHENTICATED|api key not valid|invalid api key/i.test(message)) {
      return new AuthError(`${LABEL} did not accept the API key.`, err);
    }
    if (typeof status === "number") return httpError(LABEL, this.model, status, message);
    return toProviderError(LABEL, err);
  }
}
