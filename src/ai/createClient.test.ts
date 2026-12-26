import { afterEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../core/config";
import type { ProviderId } from "../core/validation";
import { createClient, MissingKeyError } from "./createClient";

const KEYS: Partial<Record<ProviderId, string>> = {
  gemini: "KEY-gemini", anthropic: "KEY-anthropic", openai: "KEY-openai", openrouter: "KEY-openrouter", custom: "KEY-custom",
};
const HOSTS: Partial<Record<ProviderId, string>> = {
  gemini: "generativelanguage.googleapis.com", anthropic: "api.anthropic.com", openai: "api.openai.com", openrouter: "openrouter.ai", custom: "ai.example.com",
};
const config = loadConfig({ customEndpoint: { baseUrl: "https://ai.example.com/v1" } });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("API keys", () => {
  it.each(Object.keys(HOSTS) as ProviderId[])("%s gets its own key and no other", async (provider) => {
    for (const name of ["GEMINI_API_KEY", "GOOGLE_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"]) vi.stubEnv(name, "KEY-environment");
    const sent: string[] = [];
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const request = new Request(input, init);
      sent.push(`${request.url} ${JSON.stringify([...request.headers])}`);
      return new Response("{}", { status: 400 });
    });
    const client = await createClient(provider, config, async (id) => KEYS[id]);
    await client.generate({ messages: [{ role: "user", content: "hi" }] }).catch(() => undefined);
    expect(sent.length).toBeGreaterThan(0);
    for (const request of sent) {
      expect(new URL(request.split(" ")[0]).hostname).toBe(HOSTS[provider]);
      expect(new Set(request.match(/KEY-\w+/g))).toEqual(new Set([KEYS[provider]]));
    }
  });

  it("does not use a key from the environment or another provider when none is saved", async () => {
    vi.stubEnv("GEMINI_API_KEY", "KEY-environment");
    await expect(createClient("gemini", config, async () => undefined)).rejects.toBeInstanceOf(MissingKeyError);
    await expect(createClient("anthropic", config, async (id) => (id === "gemini" ? "KEY-gemini" : undefined))).rejects.toBeInstanceOf(MissingKeyError);
  });
});
