import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { RPC_URL, WEB_ROOT, testDatabaseUrl } from "./env";

/** Drops and recreates the `public` schema of the TEST database (never DATABASE_URL). */
export async function wipeTestSchema(): Promise<void> {
  const client = new PrismaClient({ datasourceUrl: testDatabaseUrl() });
  try {
    await client.$executeRawUnsafe('DROP SCHEMA IF EXISTS "public" CASCADE');
    await client.$executeRawUnsafe('CREATE SCHEMA "public"');
  } finally {
    await client.$disconnect();
  }
}

/** Applies the committed migrations to the test database with the real `npm run db:deploy`. */
export function deployTestSchema(): void {
  // A hosted test DB can drop a connection while waking up; one failed deploy would leave the shared
  // schema empty and fail every later scenario, so retry a few times before giving up.
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      deployOnce();
      return;
    } catch (err) {
      lastError = err;
      process.stderr.write(`[e2e] db:deploy attempt ${attempt} failed; retrying\n`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000 * attempt);
    }
  }
  throw lastError;
}

function deployOnce(): void {
  const npmCli = process.env.npm_execpath;
  const cmd = npmCli ? process.execPath : process.platform === "win32" ? "npm.cmd" : "npm";
  const args = npmCli ? [npmCli, "run", "db:deploy", "--silent"] : ["run", "db:deploy", "--silent"];
  execFileSync(cmd, args, {
    cwd: WEB_ROOT,
    env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    stdio: ["ignore", "ignore", "inherit"],
    shell: !npmCli && process.platform === "win32",
  });
}

/**
 * Runs once before all scenarios:
 * 1. The mock RPC must be reachable (a stopped RPC is a hard failure, not a skip).
 * 2. The test database is reset and migrated with the committed migrations.
 */
export default async function globalSetup(): Promise<void> {
  if (process.env.E2E_DISABLE_MOCK_RPC !== "1") {
    const res = await fetch(`${RPC_URL}/__ping`).catch((e: unknown) => {
      throw new Error(`Mock RPC is not reachable at ${RPC_URL}: ${e instanceof Error ? e.message : String(e)}`);
    });
    if (!res.ok) throw new Error(`Mock RPC unhealthy: HTTP ${res.status}`);
  }
  await wipeTestSchema();
  deployTestSchema();
}
