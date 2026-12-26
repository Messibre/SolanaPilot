/** The real web explorer, built for production, reading the local network and a real test database. */
import { execFileSync, spawn } from "node:child_process";
import path from "node:path";
import { killTree } from "../../src/exec/processRunner";
import { freePort, ROOT, waitFor } from "./network";

const WEB = path.join(ROOT, "web-explorer");

export async function startExplorer(rpcUrl: string): Promise<{ url: string; stop: () => void }> {
  const database = process.env.DATABASE_URL_TEST;
  if (!database) throw new Error("Set DATABASE_URL_TEST to an empty Postgres database for tests (setup.md, section 8B).");
  const port = await freePort();
  const url = `http://localhost:${port}`;
  const env = {
    ...process.env,
    NODE_ENV: "production" as const,
    DATABASE_URL: database,
    AUTH_SECRET: "flow-only-auth-secret-not-for-production-0123456789",
    AUTH_URL: url,
    AUTH_TRUST_HOST: "true",
    NEXT_PUBLIC_SITE_URL: url,
    NEXT_PUBLIC_SOLANA_NETWORK: "localnet",
    SOLANA_RPC_URL: rpcUrl,
    REGISTRY_CACHE_TTL_MS: "0",
    NEXT_TELEMETRY_DISABLED: "1",
  };
  execFileSync(process.execPath, [path.join(WEB, "node_modules", "prisma", "build", "index.js"), "migrate", "deploy"], { cwd: WEB, env, stdio: "pipe" });
  const child = spawn(process.execPath, ["e2e/support/serve.mjs", String(port)], { cwd: WEB, env, stdio: "ignore", detached: true });
  await waitFor("The explorer", 300, async () => (await fetch(`${url}/api/health`)).ok);
  return { url, stop: () => killTree(child) };
}
