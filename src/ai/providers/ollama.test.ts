import { describe, it, expect, vi } from "vitest";
import { OllamaClient } from "./ollama";
import {
  ConfigError,
  NetworkBlockedError,
  ParseFailureError,
  ProviderTimeoutError,
} from "../../core/errors";

describe("ai/providers/ollama - OllamaClient", () => {
  it("builds correct chat request payload and parses response and usage", async () => {
    let capturedUrl = "";
    let capturedOptions: RequestInit | undefined;

    const mockFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedOptions = init;
      return new Response(
        JSON.stringify({
          model: "codellama:latest",
          message: {
            role: "assistant",
            content: "{\"status\": \"ok\"}",
          },
          done: true,
          prompt_eval_count: 24,
          eval_count: 50,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const client = new OllamaClient({
      baseUrl: "http://127.0.0.1:11434",
      defaultModel: "codellama:latest",
      fetchFn: mockFetch,
    });

    const result = await client.generate({
      system: "You are a code assistant.",
      messages: [{ role: "user", content: "Generate Anchor template" }],
      jsonMode: true,
      temperature: 0.2,
    });

    expect(capturedUrl).toBe("http://127.0.0.1:11434/api/chat");
    expect(capturedOptions?.method).toBe("POST");

    const body = JSON.parse(String(capturedOptions?.body));
    expect(body.model).toBe("codellama:latest");
    expect(body.stream).toBe(true);
    expect(body.format).toBe("json");
    expect(body.options).toEqual({ num_ctx: 32768, temperature: 0.2 });
    expect(body.messages).toEqual([
      { role: "system", content: "You are a code assistant." },
      { role: "user", content: "Generate Anchor template" },
    ]);

    expect(result.text).toBe("{\"status\": \"ok\"}");
    expect(result.provider).toBe("ollama");
    expect(result.model).toBe("codellama:latest");
    expect(result.usage).toEqual({
      promptTokens: 24,
      completionTokens: 50,
      totalTokens: 74,
    });
  });

  it("joins the parts of a streamed answer", async () => {
    const lines = [
      { message: { content: "Hello " } },
      { message: { content: "world" }, done: true, done_reason: "stop", prompt_eval_count: 1, eval_count: 2 },
    ];
    const mockFetch = (async () => new Response(lines.map((l) => JSON.stringify(l)).join("\n"))) as unknown as typeof fetch;
    const result = await new OllamaClient({ fetchFn: mockFetch }).generate({ messages: [{ role: "user", content: "hi" }] });
    expect(result.text).toBe("Hello world");
    expect(result.usage?.totalTokens).toBe(3);
  });

  it("reports an answer that was cut off instead of passing on half a program", async () => {
    const mockFetch = (async () =>
      new Response(JSON.stringify({ message: { content: "pub fn" }, done: true, done_reason: "length" }))) as unknown as typeof fetch;
    await expect(new OllamaClient({ fetchFn: mockFetch }).generate({ messages: [{ role: "user", content: "hi" }] })).rejects.toThrow(/cut/i);
  });

  it("throws ParseFailureError when response content is empty", async () => {
    const mockFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          model: "codellama",
          message: { role: "assistant", content: "   " },
          done: true,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const client = new OllamaClient({ fetchFn: mockFetch });
    await expect(client.generate({ messages: [{ role: "user", content: "hi" }] })).rejects.toThrow(
      ParseFailureError
    );
  });

  it("listModels queries /api/tags and returns model list", async () => {
    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      expect(String(url)).toBe("http://127.0.0.1:11434/api/tags");
      return new Response(
        JSON.stringify({
          models: [
            { name: "codellama:latest", model: "codellama:latest" },
            { name: "llama3:latest", model: "llama3:latest" },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const client = new OllamaClient({ fetchFn: mockFetch });
    const models = await client.listModels();
    expect(models).toEqual(["codellama:latest", "llama3:latest"]);
  });

  it("healthCheck passes when default model exists in installed models", async () => {
    const mockFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          models: [{ name: "codellama:latest" }],
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const client = new OllamaClient({ defaultModel: "codellama:latest", fetchFn: mockFetch });
    await expect(client.healthCheck()).resolves.toBeUndefined();
  });

  it("healthCheck throws ConfigError with instructions when model is not installed", async () => {
    const mockFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          models: [{ name: "llama3:latest" }],
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const client = new OllamaClient({ defaultModel: "codellama:latest", fetchFn: mockFetch });
    try {
      await client.healthCheck();
      expect.fail("Expected healthCheck to throw ConfigError");
    } catch (err: unknown) {
      expect(err).toBeInstanceOf(ConfigError);
      expect((err as ConfigError).userMessage).toContain("ollama pull codellama:latest");
    }
  });

  it("maps connection failure / ECONNREFUSED to user-friendly ConfigError", async () => {
    const mockFetch = vi.fn(async () => {
      const err = new TypeError("fetch failed");
      Object.assign(err, { cause: { code: "ECONNREFUSED" } });
      throw err;
    }) as unknown as typeof fetch;

    const client = new OllamaClient({ fetchFn: mockFetch });
    try {
      await client.healthCheck();
      expect.fail("Expected healthCheck to throw ConfigError");
    } catch (err: unknown) {
      expect(err).toBeInstanceOf(ConfigError);
      expect((err as ConfigError).userMessage).toContain("Ollama is not running");
    }
  });

  it("maps request timeout to ProviderTimeoutError", async () => {
    const mockFetch = vi.fn(async () => {
      const err = new Error("The operation was aborted");
      err.name = "AbortError";
      throw err;
    }) as unknown as typeof fetch;

    const client = new OllamaClient({ fetchFn: mockFetch });
    await expect(client.generate({ messages: [{ role: "user", content: "hi" }] })).rejects.toThrow(
      ProviderTimeoutError
    );
  });

  it("refuses non-loopback URL when isLocal is false", async () => {
    const client = new OllamaClient({
      baseUrl: "https://ollama.remote-host.com",
      isLocal: false,
    });

    try {
      await client.generate({ messages: [{ role: "user", content: "hi" }] });
      expect.fail("Expected generate to throw ConfigError");
    } catch (err: unknown) {
      expect(err).toBeInstanceOf(ConfigError);
      expect((err as ConfigError).userMessage).toContain("is not on this computer");
    }
  });

  it("allows non-loopback URL when isLocal is explicitly true", async () => {
    const mockFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          model: "codellama",
          message: { role: "assistant", content: "Remote local Ollama" },
          done: true,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const client = new OllamaClient({
      baseUrl: "https://ollama.remote-host.com",
      isLocal: true,
      fetchFn: mockFetch,
    });

    const res = await client.generate({ messages: [{ role: "user", content: "hi" }] });
    expect(res.text).toBe("Remote local Ollama");
  });

  it("blocks SSRF when custom URL targets private IP range", async () => {
    const client = new OllamaClient({
      baseUrl: "https://192.168.1.50",
      isLocal: true,
    });

    await expect(client.generate({ messages: [{ role: "user", content: "hi" }] })).rejects.toThrow(
      NetworkBlockedError
    );
  });
});
