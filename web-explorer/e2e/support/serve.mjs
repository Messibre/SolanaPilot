#!/usr/bin/env node
/**
 * Starts the app under test exactly as production runs it: `next build` then `next start`.
 * Every line of server output is also appended to e2e/.logs/server.log so scenarios can
 * fail on unexpected server errors (Agent.md §18.9).
 *
 * Usage: node e2e/support/serve.mjs <port>   (E2E_SKIP_BUILD=1 reuses an existing .next build)
 */
import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const port = process.argv[2];
if (!port) throw new Error("usage: serve.mjs <port>");

const logDir = path.join(root, "e2e", ".logs");
mkdirSync(logDir, { recursive: true });
const log = createWriteStream(path.join(logDir, "server.log"), { flags: "w" });
const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");

function run(args, { tee }) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [nextBin, ...args], { cwd: root, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
    const forward = (stream, out) =>
      stream.on("data", (chunk) => {
        out.write(chunk);
        if (tee) log.write(chunk);
      });
    forward(child.stdout, process.stdout);
    forward(child.stderr, process.stderr);
    const stop = () => child.kill("SIGTERM");
    process.on("SIGTERM", stop);
    process.on("SIGINT", stop);
    child.on("exit", (code) => resolve(code ?? 1));
  });
}

if (process.env.E2E_SKIP_BUILD !== "1") {
  const code = await run(["build"], { tee: false });
  if (code !== 0) {
    process.stderr.write(`[e2e] next build failed with exit code ${code}\n`);
    process.exit(code);
  }
}
const code = await run(["start", "-p", port, "-H", "localhost"], { tee: true });
process.exit(code);
