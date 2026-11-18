import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { RPC_URL, WEB_ROOT, testDatabaseUrl } from "./env";

/**
 * Runs once before all scenarios:
 * 1. The mock RPC must be reachable (a stopped RPC is a hard failure, not a skip).
 * 2. The test database gets the schema (migrations when they exist, otherwise `db push`).
 */
export default async function globalSetup(): Promise<void> {
  if (process.env.E2E_DISABLE_MOCK_RPC !== "1") {
    const res = await fetch(`${RPC_URL}/__ping`).catch((e: unknown) => {
      throw new Error(`Mock RPC is not reachable at ${RPC_URL}: ${e instanceof Error ? e.message : String(e)}`);
    });
    if (!res.ok) throw new Error(`Mock RPC unhealthy: HTTP ${res.status}`);
  }

  const prismaBin = path.join(WEB_ROOT, "node_modules", "prisma", "build", "index.js");
  const migrationsDir = path.join(WEB_ROOT, "prisma", "migrations");
  const hasMigrations = existsSync(migrationsDir) && readdirSync(migrationsDir).some((d) => /^\d/.test(d));
  const args = hasMigrations ? ["migrate", "deploy"] : ["db", "push", "--skip-generate", "--accept-data-loss"];
  execFileSync(process.execPath, [prismaBin, ...args], {
    cwd: WEB_ROOT,
    env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    stdio: ["ignore", "ignore", "inherit"],
  });
}
