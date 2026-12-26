/**
 * Runs a request against the chosen provider with a time limit and retries. Another provider is
 * tried only when the user listed it in solanaPilot.fallbackOrder, because that sends the user's
 * code to another company.
 * Zero vscode imports allowed.
 */

import type { SolanaPilotConfig } from "../core/config";
import { classify, ProviderTimeoutError, RunCancelledError, SolanaPilotError } from "../core/errors";
import type { ProviderId } from "../core/validation";
import { redactString } from "../security/redact";
import { PROVIDERS } from "./models";
import type { LlmClient, LlmRequest, LlmResult } from "./types";

export interface LlmGatewayOptions {
  config: SolanaPilotConfig;
  /** Builds the client for one provider; throws MissingKeyError when its key is not saved. */
  createClient: (provider: ProviderId) => Promise<LlmClient>;
  /** Called before the request goes to a provider other than the chosen one. */
  onFallback?: (from: ProviderId, to: ProviderId, reason: string) => void;
  sleepFn?: (ms: number) => Promise<void>;
}

const RETRY_BASE_MS = 1000;
const FALLBACK_CATEGORIES = new Set(["provider_timeout", "provider_rate_limited", "provider_error"]);

export class LlmGateway implements LlmClient {
  constructor(private readonly options: LlmGatewayOptions) {}

  public get id(): ProviderId {
    return this.options.config.provider;
  }

  /** Throws MissingKeyError or ConfigError when the chosen provider is not set up. No network call. */
  public async assertReady(): Promise<void> {
    await this.options.createClient(this.id);
  }

  public async healthCheck(signal?: AbortSignal): Promise<void> {
    const client = await this.options.createClient(this.id);
    await client.healthCheck(signal);
  }

  public async generate(request: LlmRequest): Promise<LlmResult> {
    let firstError: SolanaPilotError;
    try {
      return await this.tryProvider(this.id, request);
    } catch (err: unknown) {
      firstError = clean(err);
    }

    let from = this.id;
    for (const next of this.fallbacks(firstError)) {
      this.options.onFallback?.(from, next, firstError.userMessage);
      try {
        return await this.tryProvider(next, request);
      } catch (err: unknown) {
        if (err instanceof RunCancelledError) throw err;
        from = next;
      }
    }
    // The first error is the one about the provider the user chose, so it is the one to show.
    throw firstError;
  }

  private fallbacks(error: SolanaPilotError): ProviderId[] {
    if (!error.retryable || !FALLBACK_CATEGORIES.has(error.category)) return [];
    return [...new Set(this.options.config.fallbackOrder)].filter((p) => p !== this.id);
  }

  private async tryProvider(provider: ProviderId, request: LlmRequest): Promise<LlmResult> {
    const { retries, timeouts } = this.options.config;
    const client = await this.options.createClient(provider);
    const timeoutMs = provider === "ollama" ? timeouts.ollamaMs : timeouts.requestMs;

    for (let attempt = 0; ; attempt++) {
      const startedAt = Date.now();
      try {
        const result = await withTimeout((signal) => client.generate({ ...request, signal }), {
          timeoutMs,
          provider,
          external: request.signal,
        });
        return { ...result, latencyMs: Date.now() - startedAt };
      } catch (err: unknown) {
        if (request.signal?.aborted) throw new RunCancelledError(undefined, err);
        const error = classify(err);
        if (!error.retryable || attempt >= retries.maxRetries) throw error;
        const waitMs = RETRY_BASE_MS * 2 ** attempt + Math.floor(Math.random() * 250);
        await this.wait(waitMs, request.signal);
      }
    }
  }

  private async wait(ms: number, signal?: AbortSignal): Promise<void> {
    if (this.options.sleepFn) await this.options.sleepFn(ms);
    else {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(done, ms);
        function done(): void {
          clearTimeout(timer);
          signal?.removeEventListener("abort", done);
          resolve();
        }
        signal?.addEventListener("abort", done, { once: true });
      });
    }
    if (signal?.aborted) throw new RunCancelledError();
  }
}

function clean(err: unknown): SolanaPilotError {
  if (err instanceof RunCancelledError) throw err;
  const error = classify(err);
  const safe = { configurable: true, writable: true };
  Object.defineProperty(error, "userMessage", { ...safe, value: redactString(error.userMessage) });
  Object.defineProperty(error, "message", { ...safe, value: redactString(error.message) });
  return error;
}

interface TimeoutOptions {
  timeoutMs: number;
  provider: ProviderId;
  external?: AbortSignal;
}

/** The signal given to fn aborts on the time limit and when the user cancels, so the request stops. */
async function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, options: TimeoutOptions): Promise<T> {
  const { timeoutMs, provider, external } = options;
  if (external?.aborted) throw new RunCancelledError();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;

  const stopped = new Promise<never>((_, reject) => {
    onAbort = () => {
      controller.abort();
      reject(new RunCancelledError());
    };
    external?.addEventListener("abort", onAbort, { once: true });
    timer = setTimeout(() => {
      controller.abort();
      const seconds = Math.round(timeoutMs / 1000);
      reject(new ProviderTimeoutError(`${PROVIDERS[provider].label} did not answer within ${seconds} seconds.`));
    }, timeoutMs);
  });

  try {
    return await Promise.race([fn(controller.signal), stopped]);
  } finally {
    clearTimeout(timer);
    if (onAbort) external?.removeEventListener("abort", onAbort);
  }
}
