import { defineConfig, devices } from "@playwright/test";

/**
 * Chat webview in a real browser (T-093). The real HTML from src/chat/html.ts and the real
 * scripts and style sheets in media/ are served by a tiny static server (see fixtures.ts); acquireVsCodeApi is
 * stubbed and extension messages are replayed with window.postMessage. See docs/TESTING.md.
 */
export default defineConfig({
  testDir: ".",
  testMatch: /.*\.spec\.ts$/,
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  retries: 0,
  timeout: 30_000,
  reporter: [["list"]],
  outputDir: "../test-results/webview",
  use: { trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 760, height: 900 } } }],
});
