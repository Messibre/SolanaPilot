/** Gives every test run its own temp folder and deletes it afterwards, so runs leave nothing behind. */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export default function setup(): () => void {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "solanapilot-unit-"));
  for (const name of ["TMPDIR", "TEMP", "TMP"]) process.env[name] = root;
  return () => fs.rmSync(root, { recursive: true, force: true });
}
