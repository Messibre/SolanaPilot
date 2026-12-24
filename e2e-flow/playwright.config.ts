import { defineConfig } from "@playwright/test";

/**
 * The proof that the whole product works: `npm run e2e:flow`. See docs/TESTING.md.
 * Needs Anchor, the Solana tools and an empty test database (DATABASE_URL_TEST).
 */
export default defineConfig({
  testDir: ".",
  testMatch: /.*\.spec\.ts$/,
  fullyParallel: false,
  // The two files share nothing: each has its own network, wallets and folders.
  workers: 2,
  forbidOnly: true,
  retries: 0,
  timeout: 15 * 60_000,
  expect: { timeout: 30_000 },
  globalSetup: "./support/setup.ts",
  reporter: [["list"]],
  outputDir: "../test-results/flow",
});
