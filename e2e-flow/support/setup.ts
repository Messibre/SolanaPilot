import { execFileSync } from "node:child_process";
import { ROOT } from "./network";

/** --ignore-keys: a fresh checkout has no key for the real address, and none is needed to load it locally. The registry program under test is always the one in this checkout. */
export default function setup(): void {
  execFileSync("anchor", ["build", "--program-name", "solanapilot_registry", "--no-idl", "--ignore-keys"], { cwd: ROOT, stdio: "inherit" });
}
