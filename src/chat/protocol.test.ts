import { describe, expect, it } from "vitest";
import {
  parseIncomingWebviewMessage,
  safeParseIncomingWebviewMessage,
  MAX_MESSAGE_TEXT_LENGTH,
} from "./protocol";

describe("chat/protocol - IncomingWebviewMessageSchema", () => {
  it("parses valid 'ask' messages", () => {
    const valid = {
      type: "ask",
      text: "How do I create a token on Solana?",
      mode: "ask",
    };
    const parsed = parseIncomingWebviewMessage(valid);
    expect(parsed).toEqual(valid);
  });

  it("parses the other messages of the panel", () => {
    for (const valid of [
      { type: "insertCode", code: "const a = 1;" },
      { type: "clearHistory" },
      { type: "approval", id: "a-1", approved: true },
      { type: "viewDiff", id: "a-1", path: "programs/a/src/lib.rs" },
      { type: "action", action: "setKey" },
      { type: "toolHelp", tool: "Anchor" },
    ]) {
      expect(parseIncomingWebviewMessage(valid)).toEqual(valid);
    }
  });

  it("only knows its own actions and needs a real yes or no", () => {
    for (const bad of [
      { type: "action", action: "workbench.action.terminal.new" },
      { type: "action", action: "change" },
      { type: "toolHelp", tool: "https://evil.example" },
      { type: "toolHelp", tool: "Anchor", url: "https://evil.example" },
      { type: "approval", id: "a-1", approved: "yes" },
      { type: "approval", id: "a-1" },
      { type: "viewDiff", id: "", path: "x" },
    ]) {
      expect(safeParseIncomingWebviewMessage(bad).success).toBe(false);
    }
  });

  it("rejects unknown message types", () => {
    const unknownType = {
      type: "unknownAction",
      text: "hello",
    };
    const result = safeParseIncomingWebviewMessage(unknownType);
    expect(result.success).toBe(false);
  });

  it("rejects messages with extra keys due to strict validation", () => {
    const withExtraKey = {
      type: "ask",
      text: "valid text",
      mode: "ask",
      unexpectedProperty: 12345,
    };
    const result = safeParseIncomingWebviewMessage(withExtraKey);
    expect(result.success).toBe(false);
  });

  it("rejects oversized message text", () => {
    const oversizedText = "x".repeat(MAX_MESSAGE_TEXT_LENGTH + 1);
    const oversizedMessage = {
      type: "ask",
      text: oversizedText,
      mode: "ask",
    };
    const result = safeParseIncomingWebviewMessage(oversizedMessage);
    expect(result.success).toBe(false);
  });

  it("accepts text exactly at the maximum allowed length", () => {
    const exactMaxText = "a".repeat(MAX_MESSAGE_TEXT_LENGTH);
    const result = safeParseIncomingWebviewMessage({
      type: "ask",
      text: exactMaxText,
      mode: "ask",
    });
    expect(result.success).toBe(true);
  });
});

describe("chat/protocol - ready, cancel and provider", () => {
  it("accepts ready, cancelRun and setProvider with a real provider id", () => {
    expect(safeParseIncomingWebviewMessage({ type: "ready" }).success).toBe(true);
    expect(safeParseIncomingWebviewMessage({ type: "cancelRun" }).success).toBe(true);
    expect(
      safeParseIncomingWebviewMessage({ type: "setProvider", provider: "anthropic", model: "claude-sonnet" }).success,
    ).toBe(true);
  });

  it("rejects provider ids that the solanaPilot.provider setting does not allow", () => {
    expect(safeParseIncomingWebviewMessage({ type: "setProvider", provider: "deepseek", model: "x" }).success).toBe(false);
    expect(safeParseIncomingWebviewMessage({ type: "setProvider", provider: "openaiCompatible", model: "x" }).success).toBe(false);
  });

  it("rejects an insertCode echo without code (the old webview did this after every insert)", () => {
    expect(safeParseIncomingWebviewMessage({ type: "insertCode" }).success).toBe(false);
  });
});
