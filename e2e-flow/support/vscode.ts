/** Installs the packaged extension into an empty VS Code profile and drives it like a person. */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { _electron, expect, type ElectronApplication, type FrameLocator, type Page } from "@playwright/test";
import { downloadAndUnzipVSCode, resolveCliArgsFromVSCodeExecutablePath } from "@vscode/test-electron";
import { ROOT } from "./network";

export interface Editor {
  app: ElectronApplication;
  page: Page;
  panel: FrameLocator;
  command(title: string): Promise<void>;
}

export function packageExtension(folder: string): string {
  const file = path.join(folder, "solanapilot.vsix");
  execFileSync(process.execPath, [path.join(ROOT, "node_modules", "@vscode", "vsce", "vsce"), "package", "--out", file], { cwd: ROOT, stdio: "pipe" });
  return file;
}

export async function openEditor(input: { folder: string; project: string; vsix: string; settings: Record<string, unknown> }): Promise<Editor> {
  const executablePath = process.env.VSCODE_EXECUTABLE_PATH ?? (await downloadAndUnzipVSCode());
  const userData = path.join(input.folder, "profile");
  const extensions = path.join(input.folder, "extensions");
  fs.mkdirSync(path.join(userData, "User"), { recursive: true });
  fs.writeFileSync(path.join(userData, "User", "settings.json"), JSON.stringify(input.settings));
  const profile = ["--user-data-dir", userData, "--extensions-dir", extensions, "--no-sandbox"];

  const [cli, ...cliArgs] = resolveCliArgsFromVSCodeExecutablePath(executablePath);
  const own = cliArgs.filter((arg) => !arg.startsWith("--extensions-dir") && !arg.startsWith("--user-data-dir"));
  execFileSync(cli, [...own, ...profile, "--install-extension", input.vsix], { stdio: "pipe" });

  const env = { ...process.env } as Record<string, string>;
  for (const name of Object.keys(env)) if (name.startsWith("VSCODE_") || name === "ELECTRON_RUN_AS_NODE") delete env[name];
  const app = await _electron.launch({
    executablePath,
    args: [input.project, ...profile, "--password-store=basic", "--skip-welcome", "--skip-release-notes", "--disable-gpu", "--disable-updates", "--disable-telemetry"],
    env,
    timeout: 60_000,
  });
  const page = await app.firstWindow();
  await page.waitForSelector(".monaco-workbench", { timeout: 60_000 });
  return {
    app,
    page,
    panel: page.frameLocator("iframe.webview.ready").frameLocator("iframe#active-frame"),
    async command(title) {
      const row = page.locator(".quick-input-list .monaco-list-row", { hasText: title }).first();
      // Right after a trust change or a closed dialog, VS Code can swallow the first key press.
      await expect(async () => {
        // A list that is already open does not show commands that arrived later.
        await page.keyboard.press("Escape");
        await page.keyboard.press("F1");
        await page.locator(".quick-input-widget input").first().fill(`>${title}`, { timeout: 2000 });
        await row.click({ timeout: 5000 });
      }).toPass({ timeout: 60_000 });
    },
  };
}
