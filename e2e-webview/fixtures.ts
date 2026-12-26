import { test as base, expect, type Page } from "@playwright/test";
import http from "node:http";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { buildChatHtml } from "../src/chat/html";
import type { WebviewOutgoingMessage } from "../src/chat/protocol";

const ROOT = path.resolve(__dirname, "..");

/** Subset of real VS Code theme variables (Default Dark Modern / Default Light Modern). */
export const THEMES = {
  dark: {
    bodyClass: "vscode-dark",
    vars: {
      "--vscode-editor-background": "#1f1f1f",
      "--vscode-editor-foreground": "#cccccc",
      "--vscode-sideBar-background": "#181818",
      "--vscode-editorWidget-background": "#202020",
      "--vscode-widget-border": "#313131",
      "--vscode-descriptionForeground": "#9d9d9d",
      "--vscode-font-family": "-apple-system, 'Segoe UI', sans-serif",
      "--vscode-font-size": "13px",
      "--vscode-editor-font-family": "Consolas, 'Courier New', monospace",
    },
  },
  light: {
    bodyClass: "vscode-light",
    vars: {
      "--vscode-editor-background": "#ffffff",
      "--vscode-editor-foreground": "#3b3b3b",
      "--vscode-sideBar-background": "#f8f8f8",
      "--vscode-editorWidget-background": "#f8f8f8",
      "--vscode-widget-border": "#e5e5e5",
      "--vscode-descriptionForeground": "#3b3b3b",
      "--vscode-input-background": "#ffffff",
      "--vscode-input-foreground": "#3b3b3b",
      "--vscode-input-border": "#cecece",
      "--vscode-input-placeholderForeground": "#767676",
      "--vscode-textLink-foreground": "#005fb8",
      "--vscode-errorForeground": "#c72e0f",
      "--vscode-editorWarning-foreground": "#855f00",
      "--vscode-testing-iconPassed": "#1a7f37",
      "--vscode-font-family": "-apple-system, 'Segoe UI', sans-serif",
      "--vscode-font-size": "13px",
      "--vscode-editor-font-family": "Consolas, 'Courier New', monospace",
    },
  },
  highContrast: {
    bodyClass: "vscode-high-contrast",
    vars: {
      "--vscode-editor-background": "#000000",
      "--vscode-editor-foreground": "#ffffff",
      "--vscode-editorWidget-background": "#0c141f",
      "--vscode-widget-border": "#6fc3df",
      "--vscode-contrastBorder": "#6fc3df",
      "--vscode-focusBorder": "#f38518",
      "--vscode-descriptionForeground": "#ffffff",
      "--vscode-input-background": "#000000",
      "--vscode-input-foreground": "#ffffff",
      "--vscode-input-border": "#6fc3df",
      "--vscode-input-placeholderForeground": "#b3b3b3",
      "--vscode-textLink-foreground": "#21a6ff",
      "--vscode-errorForeground": "#f48771",
      "--vscode-button-background": "#000000",
      "--vscode-button-foreground": "#ffffff",
      "--vscode-font-family": "-apple-system, 'Segoe UI', sans-serif",
      "--vscode-font-size": "13px",
      "--vscode-editor-font-family": "Consolas, 'Courier New', monospace",
    },
  },
} as const;

export type ThemeName = keyof typeof THEMES;

export interface Webview {
  page: Page;
  /** Replays a message as if the extension had posted it. */
  send(msg: WebviewOutgoingMessage | Record<string, unknown>): Promise<void>;
  /** Messages the webview posted to the extension (via the stubbed acquireVsCodeApi). */
  posted(): Promise<Array<Record<string, unknown>>>;
  cspViolations: string[];
  pageErrors: string[];
}

interface Fixtures {
  theme: ThemeName;
  webview: Webview;
}

interface WorkerFixtures {
  origin: string;
}

const NONCE = "e2eNonceAbcdefghijklmnopqrstuvwx";

export const test = base.extend<Fixtures, WorkerFixtures>({
  origin: [
    async ({}, use) => {
      let origin = "";
      const server = http.createServer((req, res) => {
        const url = new URL(req.url ?? "/", "http://x");
        if (url.pathname === "/" || url.pathname === "/index.html") {
          const html = buildChatHtml({
            cspSource: origin,
            styleUri: `${origin}/media/chat.css`,
            scriptUri: `${origin}/media/chat.js`,
            nonce: NONCE,
          });
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(html);
          return;
        }
        const file = { "/media/chat.css": "media/chat.css", "/media/chat.js": "media/chat.js" }[url.pathname];
        if (!file) {
          res.writeHead(404).end();
          return;
        }
        res.writeHead(200, { "Content-Type": file.endsWith(".css") ? "text/css" : "text/javascript" });
        res.end(readFileSync(path.join(ROOT, file)));
      });
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      await use(origin);
      await new Promise<void>((r) => server.close(() => r()));
    },
    { scope: "worker" },
  ],

  theme: ["dark", { option: true }],

  webview: async ({ page, origin, theme }, use) => {
    const t = THEMES[theme];
    const cspViolations: string[] = [];
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") pageErrors.push(m.text());
    });
    await page.exposeFunction("__cspViolation", (v: string) => cspViolations.push(v));

    // Stands in for VS Code: the API stub, the theme class and the --vscode-* variables. Init scripts
    // run outside the page CSP, exactly like VS Code's own preload.
    await page.addInitScript(
      ({ bodyClass, vars }) => {
        const w = window as unknown as {
          __posted: unknown[];
          acquireVsCodeApi?: () => { postMessage(m: unknown): void };
          __cspViolation(v: string): void;
        };
        w.__posted = [];
        w.acquireVsCodeApi = () => ({ postMessage: (m: unknown) => w.__posted.push(JSON.parse(JSON.stringify(m))) });
        document.addEventListener("securitypolicyviolation", (e) =>
          w.__cspViolation(`${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`),
        );
        document.addEventListener("DOMContentLoaded", () => {
          for (const [k, v] of Object.entries(vars)) document.documentElement.style.setProperty(k, v);
          document.body.classList.add(bodyClass);
        });
      },
      { bodyClass: t.bodyClass, vars: t.vars as Record<string, string> },
    );

    await page.goto(`${origin}/index.html`);
    await expect(page.locator("#input")).toBeVisible();

    const api: Webview = {
      page,
      cspViolations,
      pageErrors,
      async send(msg) {
        await page.evaluate((m) => window.postMessage(m, "*"), msg as Record<string, unknown>);
      },
      async posted() {
        return page.evaluate(() => (window as unknown as { __posted: Array<Record<string, unknown>> }).__posted);
      },
    };
    await use(api);

    // Every scenario: the CSP must not have blocked anything and the page must not have thrown.
    expect(cspViolations, "CSP violations").toEqual([]);
    expect(pageErrors, "page errors / console errors").toEqual([]);
  },
});

export { expect };
