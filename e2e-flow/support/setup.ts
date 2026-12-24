import { execFileSync } from "node:child_process";
import { ROOT } from "./network";

/** --ignore-keys: a fresh checkout has no key for the real address, and none is needed to load it locally. The registry program under test is always the one in this checkout. */
export default function setup(): void {
  // The website needs a database. Said before the build, not minutes later.
  if (!process.env.DATABASE_URL_TEST) {
    throw new Error("DATABASE_URL_TEST is missing. It is the address of an empty Postgres database for tests. See docs/TESTING.md.");
  }
  execFileSync("anchor", ["build", "--program-name", "solanapilot_registry", "--no-idl", "--ignore-keys"], { cwd: ROOT, stdio: "inherit" });
}
