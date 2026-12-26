import { describe, expect, it } from "vitest";
import { buildChatHtml, type WebviewHtmlOptions } from "./html";

describe("Webview HTML Builder (T-051)", () => {
  const defaultOptions: WebviewHtmlOptions = {
    cspSource: "vscode-webview://*",
    styleUris: ["vscode-resource://media/chat.css", "vscode-resource://media/chat/path.css"],
    scriptUri: "vscode-resource://media/chat.js",
    nonce: "test-random-nonce-1234567890abcdef",
  };

  it("includes CSP with nonce and default-src 'none'", () => {
    const html = buildChatHtml(defaultOptions);
    expect(html).toContain("Content-Security-Policy");
    expect(html).toContain("default-src 'none'");
    expect(html).toContain(`script-src 'nonce-${defaultOptions.nonce}'`);
    expect(html).toContain(`style-src ${defaultOptions.cspSource}`);
  });

  it("links chat.css and chat.js via webview URIs with nonce on script", () => {
    const html = buildChatHtml(defaultOptions);
    expect(html).toContain('href="vscode-resource://media/chat.css"');
    expect(html).toContain('href="vscode-resource://media/chat/path.css"');
    expect(html).toContain(`nonce="${defaultOptions.nonce}"`);
    expect(html).toContain('src="vscode-resource://media/chat.js"');
  });

  it("contains zero inline event handlers (no onclick, onchange, onsubmit, etc.)", () => {
    const html = buildChatHtml(defaultOptions);
    const inlineHandlerPattern = /\son[a-z]+\s*=/i;
    expect(html).not.toMatch(inlineHandlerPattern);
  });

  it("contains zero remote URLs (no https://, http://, cdn, unpkg, etc.)", () => {
    const html = buildChatHtml(defaultOptions);
    const bodyWithoutCsp = html.replace(/<meta[^>]*Content-Security-Policy[^>]*>/i, "");
    expect(bodyWithoutCsp).not.toMatch(/href\s*=\s*["'](?:\/\/|https?:)/i);
    expect(bodyWithoutCsp).not.toMatch(/src\s*=\s*["'](?:\/\/|https?:)/i);
    expect(bodyWithoutCsp).not.toMatch(/url\(["']?(?:\/\/|https?:)/i);
    expect(bodyWithoutCsp).not.toMatch(/https?:\/\//i);
  });

  it("blocks a changed base address and form posts", () => {
    const html = buildChatHtml(defaultOptions);
    expect(html).toContain("base-uri 'none'");
    expect(html).toContain("form-action 'none'");
  });

  it("announces the conversation and the status, and labels every field", () => {
    const html = buildChatHtml(defaultOptions);
    expect(html).toContain('role="log"');
    expect(html).toContain('role="status"');
    for (const id of ["input", "provider", "model"]) expect(html).toContain(`<label for="${id}"`);
  });
});
