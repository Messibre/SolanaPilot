/**
 * E2E environment: ports, test database URL and the env handed to the app under test.
 *
 * Hard rule (Agent.md §18, setup.md 8B): tests only ever use DATABASE_URL_TEST.
 * If it is missing, or equal to DATABASE_URL, we refuse to run instead of faking a database.
 */
import { readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

export const WEB_ROOT = path.resolve(__dirname, "..", "..");

function readDotEnvLocal(): Record<string, string> {
  const file = path.join(WEB_ROOT, ".env.local");
  if (!existsSync(file)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*"?(.*?)"?\s*$/.exec(line);
    if (m && !line.trimStart().startsWith("#")) out[m[1]] = m[2];
  }
  return out;
}

function freePort(): number {
  const r = spawnSync(
    process.execPath,
    ["-e", "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{process.stdout.write(String(s.address().port));s.close()})"],
    { encoding: "utf8" },
  );
  const port = Number(r.stdout);
  if (!Number.isInteger(port) || port <= 0) throw new Error("could not allocate a free port");
  return port;
}

/** Ports are chosen once in the runner process and inherited by workers through process.env. */
process.env.E2E_APP_PORT ??= String(freePort());
process.env.E2E_RPC_PORT ??= String(freePort());

export const APP_PORT = Number(process.env.E2E_APP_PORT);
export const RPC_PORT = Number(process.env.E2E_RPC_PORT);
export const APP_URL = `http://localhost:${APP_PORT}`;
export const RPC_URL = `http://127.0.0.1:${RPC_PORT}`;

export function testDatabaseUrl(): string {
  const local = readDotEnvLocal();
  const url = process.env.DATABASE_URL_TEST ?? local.DATABASE_URL_TEST;
  if (!url) {
    throw new Error(
      "BLOCKED: DATABASE_URL_TEST is not set (env or web-explorer/.env.local). " +
        "Create a separate, empty Postgres database for tests (setup.md §8B). Refusing to fake one.",
    );
  }
  const real = process.env.DATABASE_URL ?? local.DATABASE_URL;
  if (real && real === url) {
    throw new Error("BLOCKED: DATABASE_URL_TEST equals DATABASE_URL. Tests wipe tables; use a separate database.");
  }
  return withConnectTimeout(url);
}

/**
 * Hosted test databases (e.g. Neon) suspend when idle and need several seconds to wake; Prisma's
 * default 5 s connect timeout then fails with P1001. Add connect_timeout=30 unless the URL sets one.
 */
function withConnectTimeout(url: string): string {
  try {
    const u = new URL(url);
    if (!u.searchParams.has("connect_timeout")) u.searchParams.set("connect_timeout", "30");
    return u.toString();
  } catch {
    return url;
  }
}

/** Environment for `next build`/`next start` and the mock RPC. Test-only values, never real secrets. */
export function appEnv(): Record<string, string> {
  return {
    NODE_ENV: "production",
    DATABASE_URL: testDatabaseUrl(),
    AUTH_SECRET: "e2e-only-auth-secret-not-for-production-0123456789",
    AUTH_URL: APP_URL,
    AUTH_TRUST_HOST: "true",
    // Lets scenarios use distinct client IPs (x-forwarded-for) so rate-limit state never leaks between them.
    TRUST_PROXY: "1",
    AUTH_GITHUB_ID: "e2e-github-client-id",
    AUTH_GITHUB_SECRET: "e2e-github-client-secret",
    SOLANA_RPC_URL: RPC_URL,
    // Scenarios switch the mock RPC mode between page loads; the server cache must not hide that.
    REGISTRY_CACHE_TTL_MS: "0",
    // Baked in at build time, so it must not depend on the per-run port.
    NEXT_PUBLIC_SITE_URL: "https://explorer.e2e.test",
    NEXT_PUBLIC_SOLANA_NETWORK: "localnet",
    NEXT_TELEMETRY_DISABLED: "1",
    E2E_RPC_PORT: String(RPC_PORT),
    E2E_APP_PORT: String(APP_PORT),
  };
}

export const SERVER_LOG = path.join(WEB_ROOT, "e2e", ".logs", "server.log");
