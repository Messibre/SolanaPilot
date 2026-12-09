/**
 * Extension host smoke test launcher (T-094). Downloads (first run) and starts a real VS Code with
 * this extension in development mode, runs ./suite.ts inside it, and exits non-zero on failure.
 * Usage: npm run test:host
 */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { runTests } from "@vscode/test-electron";

async function main(): Promise<void> {
  const root = path.resolve(__dirname, "..", "..");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "solanapilot-host-"));
  const workspace = path.join(tmp, "workspace");
  fs.mkdirSync(workspace);
  // Isolated profile, pre-seeded so the suite never writes settings.json at runtime (that would start
  // VS Code's own JSON language server and muddy the open-handle check).
  const userDir = path.join(tmp, "user-data", "User");
  fs.mkdirSync(userDir, { recursive: true });
  fs.writeFileSync(path.join(userDir, "settings.json"), JSON.stringify({ "solanaPilot.provider": "mock" }, null, 2));

  try {
    // VSCODE_EXECUTABLE_PATH: use an installed VS Code (isolated profile below) instead of downloading.
    const installed = process.env.VSCODE_EXECUTABLE_PATH;
    await runTests({
      ...(installed ? { vscodeExecutablePath: installed } : { version: process.env.VSCODE_TEST_VERSION ?? "stable" }),
      extensionDevelopmentPath: root,
      extensionTestsPath: path.join(root, "out", "test-host", "suite.js"),
      launchArgs: [
        workspace,
        "--disable-extensions",
        "--disable-workspace-trust",
        "--skip-welcome",
        "--skip-release-notes",
        "--user-data-dir",
        path.join(tmp, "user-data"),
        "--extensions-dir",
        path.join(tmp, "extensions"),
      ],
    });
    process.stdout.write("[test-host] smoke test PASSED\n");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`[test-host] smoke test FAILED or could not start VS Code: ${message}\n`);
    process.exitCode = 1;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

void main();
