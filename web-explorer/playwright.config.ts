import { defineConfig, devices } from "@playwright/test";
import { APP_PORT, APP_URL, RPC_PORT, RPC_URL, appEnv } from "./e2e/support/env";

/**
 * E2E harness (T-080): production build + mock Solana RPC (IDL-encoded accounts) + test DB.
 * See docs/TESTING.md. Ports are allocated at start-up so runs never collide with `next dev`.
 */
const env = appEnv();

export default defineConfig({
  testDir: "./e2e",
  testMatch: /.*\.spec\.ts$/,
  fullyParallel: false,
  workers: 1, // one shared test DB and one mock RPC whose mode is global state
  forbidOnly: true,
  retries: 0,
  timeout: 90_000, // generous: the sign-in callback alone can take several seconds on a loaded machine
  // 30 s: with a remote test DB (e.g. Neon) one sign-in round trip can take >10 s on a cold start.
  expect: { timeout: 30_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  globalSetup: "./e2e/support/global-setup.ts",
  use: {
    baseURL: APP_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } }],
  webServer: [
    // E2E_DISABLE_MOCK_RPC=1 runs without the RPC (red-green check: the suite must then fail).
    ...(process.env.E2E_DISABLE_MOCK_RPC === "1"
      ? []
      : [
          {
            command: `node scripts/mock-rpc.mjs --port ${RPC_PORT}`,
            url: `${RPC_URL}/__ping`,
            reuseExistingServer: false,
            timeout: 120_000, // generous: first start on a cold or busy disk can be slow
            env,
            stdout: "pipe" as const,
          },
        ]),
    {
      command: `node e2e/support/serve.mjs ${APP_PORT}`,
      url: `${APP_URL}/api/health`,
      reuseExistingServer: false,
      timeout: 1_200_000, // includes `next build` (slow disks/VMs can take >10 min)
      env,
      stdout: "ignore",
      stderr: "pipe",
    },
  ],
});
