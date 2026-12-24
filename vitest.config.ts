import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
    environment: "node",
    globalSetup: ["src/test-support/tempRoot.ts"],
    setupFiles: ["src/test-support/noNetwork.ts"],
  },
});
