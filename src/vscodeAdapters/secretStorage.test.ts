import { describe, expect, it } from "vitest";
import { deleteProviderKey, getProviderKey, secretName, storeProviderKey, validateKeyForProvider } from "./secretStorage";

function fakeSecrets(initial: Record<string, string> = {}) {
  const slots = new Map(Object.entries(initial));
  return {
    slots,
    get: async (name: string) => slots.get(name),
    store: async (name: string, value: string) => void slots.set(name, value),
    delete: async (name: string) => void slots.delete(name),
  };
}

describe("saved keys", () => {
  it("keeps one key for each provider", async () => {
    const secrets = fakeSecrets();
    await storeProviderKey(secrets, "openai", " sk-openai ");
    expect(await getProviderKey(secrets, "openai")).toBe("sk-openai");
    expect(await getProviderKey(secrets, "openrouter")).toBeUndefined();
    await deleteProviderKey(secrets, "openai");
    expect(secrets.slots.size).toBe(0);
  });

  it("ties a custom server's key to its address", async () => {
    const secrets = fakeSecrets();
    await storeProviderKey(secrets, "custom", "secret", "https://a.example/v1");
    expect(await getProviderKey(secrets, "custom", "https://a.example/v2")).toBe("secret");
    expect(await getProviderKey(secrets, "custom", "https://evil.example/v1")).toBeUndefined();
    expect(await getProviderKey(secrets, "custom", "")).toBeUndefined();
  });

  it("does not hand out a key that belongs to another company", async () => {
    const secrets = fakeSecrets({ [secretName("openai")]: "sk-or-v1-abc" });
    expect(await getProviderKey(secrets, "openai")).toBeUndefined();
  });

  it("finds a Gemini key saved by version 1.0.0, and removes it too", async () => {
    const secrets = fakeSecrets({ "solanaPilot.geminiApiKey": "AIzaOld" });
    expect(await getProviderKey(secrets, "gemini")).toBe("AIzaOld");
    await deleteProviderKey(secrets, "gemini");
    expect(await getProviderKey(secrets, "gemini")).toBeUndefined();
  });

  it("notices a wrong key before saving", () => {
    expect(validateKeyForProvider("openai", `sk-ant-${"a".repeat(40)}`)).toMatch(/anthropic/);
    expect(validateKeyForProvider("gemini", "short")).toMatch(/too short/);
    expect(validateKeyForProvider("gemini", " ")).toMatch(/Paste/);
    expect(validateKeyForProvider("anthropic", `sk-ant-${"a".repeat(40)}`)).toBeUndefined();
    expect(validateKeyForProvider("custom", "abc")).toBeUndefined();
  });
});
