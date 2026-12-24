import { describe, it, expect, vi } from "vitest";
import { createClient, MissingKeyError } from "./createClient";
import { LlmGateway } from "./gateway";
import type { LlmClient, LlmRequest, LlmResult } from "./types";
import { loadConfig } from "../core/config";
import {
  AuthError,
  ProviderError,
  ProviderTimeoutError,
  ProviderRateLimitedError,
  RunCancelledError,
} from "../core/errors";

function createMockClient(
  id: "gemini" | "anthropic" | "openai" | "ollama" | "mock",
  generateFn: (req: LlmRequest) => Promise<LlmResult>
): LlmClient {
  return {
    id,
    generate: vi.fn().mockImplementation(generateFn),
    healthCheck: vi.fn().mockResolvedValue(undefined),
  };
}

describe("ai/gateway - LlmGateway", () => {
  it("fails fast with MissingKeyError before network call if required API key is missing", async () => {
    const config = loadConfig({ provider: "gemini" });
    const network = vi.spyOn(globalThis, "fetch");
    const asked: string[] = [];

    const gateway = new LlmGateway({
      config,
      createClient: (id) => createClient(id, config, async (provider) => void asked.push(provider)),
    });

    await expect(
      gateway.generate({ messages: [{ role: "user", content: "hi" }] })
    ).rejects.toThrow(MissingKeyError);

    expect(asked).toEqual(["gemini"]);
    expect(network).not.toHaveBeenCalled();
    network.mockRestore();
  });

  it("never includes API key in error message when call fails", async () => {
    const SECRET_KEY = "AIzaSySecretKeyValue123456789";
    const config = loadConfig({ provider: "gemini" });
    const mockClient = createMockClient("gemini", async () => {
      throw new Error(`Unauthorized with key: ${SECRET_KEY}`);
    });

    const gateway = new LlmGateway({
      config,
      createClient: async () => mockClient,
      sleepFn: async () => {},
    });

    try {
      await gateway.generate({ messages: [{ role: "user", content: "hi" }] });
      expect.fail("Should have thrown");
    } catch (err: unknown) {
      const errorStr = String(err) + ((err as Error)?.message || "");
      expect(errorStr).not.toContain(SECRET_KEY);
    }
  });

  it("handles timeout with ProviderTimeoutError using AbortSignal", async () => {
    const config = loadConfig({
      provider: "mock",
      timeouts: { requestMs: 1000 },
      retries: { maxRetries: 0 },
    });

    const mockClient = createMockClient("mock", (req) => {
      return new Promise<LlmResult>((_resolve, reject) => {
        req.signal?.addEventListener("abort", () => {
          reject(new ProviderTimeoutError("Request aborted due to timeout"));
        });
      });
    });

    const gateway = new LlmGateway({
      config,
      createClient: async () => mockClient,
      sleepFn: async () => {},
    });

    await expect(
      gateway.generate({ messages: [{ role: "user", content: "hi" }] })
    ).rejects.toThrow(ProviderTimeoutError);
  });

  it("retries 429 rate limit with exponential backoff and succeeds on second attempt", async () => {
    const sleepMock = vi.fn().mockResolvedValue(undefined);
    const config = loadConfig({
      provider: "mock",
      retries: { maxRetries: 2 },
    });

    let attempts = 0;
    const mockClient = createMockClient("mock", async () => {
      attempts++;
      if (attempts === 1) {
        throw new ProviderRateLimitedError("Rate limited");
      }
      return {
        text: "success after retry",
        provider: "mock",
        model: "mock-model",
      };
    });

    const gateway = new LlmGateway({
      config,
      createClient: async () => mockClient,
      sleepFn: sleepMock,
    });

    const result = await gateway.generate({
      messages: [{ role: "user", content: "hi" }],
    });

    expect(result.text).toBe("success after retry");
    expect(attempts).toBe(2);
    expect(sleepMock).toHaveBeenCalledTimes(1);
  });

  it("does not retry 401 AuthError (fails fast)", async () => {
    const sleepMock = vi.fn();
    const config = loadConfig({
      provider: "mock",
      retries: { maxRetries: 2 },
    });

    let attempts = 0;
    const mockClient = createMockClient("mock", async () => {
      attempts++;
      throw new AuthError("Invalid authentication credentials");
    });

    const gateway = new LlmGateway({
      config,
      createClient: async () => mockClient,
      sleepFn: sleepMock,
    });

    await expect(
      gateway.generate({ messages: [{ role: "user", content: "hi" }] })
    ).rejects.toThrow(AuthError);

    expect(attempts).toBe(1);
    expect(sleepMock).not.toHaveBeenCalled();
  });

  it("does not retry 400 Bad Request / non-retryable error (fails fast)", async () => {
    const sleepMock = vi.fn();
    const config = loadConfig({
      provider: "mock",
      retries: { maxRetries: 2 },
    });

    let attempts = 0;
    const mockClient = createMockClient("mock", async () => {
      attempts++;
      throw new ProviderError("Bad request: invalid schema", false); // retryable = false
    });

    const gateway = new LlmGateway({
      config,
      createClient: async () => mockClient,
      sleepFn: sleepMock,
    });

    await expect(
      gateway.generate({ messages: [{ role: "user", content: "hi" }] })
    ).rejects.toThrow(ProviderError);

    expect(attempts).toBe(1);
    expect(sleepMock).not.toHaveBeenCalled();
  });

  it("falls back to next provider in fallbackOrder on provider_error/timeout", async () => {
    const config = loadConfig({
      provider: "gemini",
      fallbackOrder: ["anthropic"],
      retries: { maxRetries: 0 }, // no retries to test immediate fallback
    });

    const geminiClient = createMockClient("gemini", async () => {
      throw new ProviderError("Gemini internal service outage", true);
    });

    const anthropicClient = createMockClient("anthropic", async () => ({
      text: "hello from anthropic fallback",
      provider: "anthropic",
      model: "claude-3-5-sonnet",
    }));

    const gateway = new LlmGateway({
      config,
      createClient: async (id) => (id === "gemini" ? geminiClient : anthropicClient),
      sleepFn: async () => {},
    });

    const result = await gateway.generate({
      messages: [{ role: "user", content: "hi" }],
    });

    expect(result.text).toBe("hello from anthropic fallback");
    expect(result.provider).toBe("anthropic");
    expect(geminiClient.generate).toHaveBeenCalledTimes(1);
    expect(anthropicClient.generate).toHaveBeenCalledTimes(1);
  });

  it("does not fallback when error is AuthError or ConfigError", async () => {
    const config = loadConfig({
      provider: "gemini",
      fallbackOrder: ["anthropic"],
    });

    const geminiClient = createMockClient("gemini", async () => {
      throw new AuthError("Unauthorized: bad key");
    });

    const anthropicClient = createMockClient("anthropic", async () => ({
      text: "should not be called",
      provider: "anthropic",
      model: "claude",
    }));

    const gateway = new LlmGateway({
      config,
      createClient: async (id) => (id === "gemini" ? geminiClient : anthropicClient),
      sleepFn: async () => {},
    });

    await expect(
      gateway.generate({ messages: [{ role: "user", content: "hi" }] })
    ).rejects.toThrow(AuthError);

    expect(anthropicClient.generate).not.toHaveBeenCalled();
  });

  it("never tries another provider unless the user listed it, however the first one fails", async () => {
    for (const error of [new ProviderError("outage", true), new ProviderTimeoutError(), new ProviderRateLimitedError()]) {
      const config = loadConfig({ provider: "gemini", retries: { maxRetries: 0 } });
      const asked: string[] = [];
      const gateway = new LlmGateway({
        config,
        createClient: async (id) => {
          asked.push(id);
          return createMockClient("gemini", async () => {
            throw error;
          });
        },
        sleepFn: async () => {},
      });
      await expect(gateway.generate({ messages: [{ role: "user", content: "my code" }] })).rejects.toBe(error);
      expect(asked).toEqual(["gemini"]);
    }
  });

  it("tells the user before a request goes to a fallback provider", async () => {
    const events: string[] = [];
    const gateway = new LlmGateway({
      config: loadConfig({ provider: "gemini", fallbackOrder: ["anthropic"], retries: { maxRetries: 0 } }),
      createClient: async (id) =>
        createMockClient(id === "gemini" ? "gemini" : "anthropic", async () => {
          events.push(`ask ${id}`);
          if (id === "gemini") throw new ProviderError("outage", true);
          return { text: "ok", provider: "anthropic", model: "m" };
        }),
      onFallback: (from, to) => events.push(`${from} to ${to}`),
      sleepFn: async () => {},
    });
    await gateway.generate({ messages: [{ role: "user", content: "hi" }] });
    expect(events).toEqual(["ask gemini", "gemini to anthropic", "ask anthropic"]);
  });

  describe("cancellation via request.signal", () => {
    /** A provider request that only ends when its own signal aborts (like fetch does). */
    const hangingClient = (id: "mock" | "ollama", seen: AbortSignal[]) =>
      createMockClient(id, (req) => {
        if (req.signal) seen.push(req.signal);
        return new Promise<LlmResult>((_, reject) => {
          req.signal?.addEventListener("abort", () => {
            const err = new Error("This operation was aborted");
            err.name = "AbortError";
            reject(err);
          });
        });
      });

    it("aborts the in-flight provider request and rejects with RunCancelledError, no retry or fallback", async () => {
      const config = loadConfig({ provider: "mock", fallbackOrder: ["ollama"] });
      const seen: AbortSignal[] = [];
      const primary = hangingClient("mock", seen);
      const fallback = hangingClient("ollama", []);
      const sleepFn = vi.fn(async () => {});
      const gateway = new LlmGateway({
        config,
        createClient: async (id) => (id === "mock" ? primary : fallback),
        sleepFn,
      });
      const controller = new AbortController();

      const pending = gateway.generate({
        messages: [{ role: "user", content: "hi" }],
        signal: controller.signal,
      });
      await vi.waitFor(() => expect(seen).toHaveLength(1));
      controller.abort();

      await expect(pending).rejects.toBeInstanceOf(RunCancelledError);
      expect(seen[0].aborted).toBe(true);
      expect(primary.generate).toHaveBeenCalledTimes(1);
      expect(fallback.generate).not.toHaveBeenCalled();
      expect(sleepFn).not.toHaveBeenCalled();
    });

    it("does not call the provider when the signal is already aborted", async () => {
      const config = loadConfig({ provider: "mock" });
      const client = hangingClient("mock", []);
      const gateway = new LlmGateway({ config, createClient: async () => client });
      const controller = new AbortController();
      controller.abort();

      await expect(
        gateway.generate({ messages: [{ role: "user", content: "hi" }], signal: controller.signal })
      ).rejects.toBeInstanceOf(RunCancelledError);
      expect(client.generate).not.toHaveBeenCalled();
    });
  });
});
