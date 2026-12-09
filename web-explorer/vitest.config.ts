import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    include: ["**/*.test.ts", "**/*.test.tsx"],
    environment: "node",
    server: {
      deps: {
        inline: ["next-auth"],
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./"),
      "next/server": path.resolve(__dirname, "./node_modules/next/server.js"),
      // `server-only` throws outside a React Server Components build; unit tests run in plain Node.
      "server-only": path.resolve(__dirname, "./test/stubs/server-only.ts"),
    },
  },
});

