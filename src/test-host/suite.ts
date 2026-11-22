/**
 * Runs INSIDE a real VS Code extension host (loaded by @vscode/test-electron). Throwing fails the run.
 * Checks (T-094):
 * 1. The extension activates.
 * 2. Every command contributed in package.json is registered.
 * 3. "Show Logs" and "Test Connection" (mock provider) run without throwing.
 * 4. After deactivate(), no extra child processes or sockets are left open.
 */
import * as path from "path";
import { pathToFileURL } from "url";
import * as vscode from "vscode";

const EXTENSION_ID = "solanapilot-dev.solanapilot";

type HandleCounts = Record<string, number>;

function handleCounts(): HandleCounts {
  const getHandles = (process as unknown as { _getActiveHandles?: () => object[] })._getActiveHandles;
  const counts: HandleCounts = {};
  for (const h of getHandles ? getHandles.call(process) : []) {
    const name = h.constructor?.name ?? "unknown";
    counts[name] = (counts[name] ?? 0) + 1;
  }
  return counts;
}

function log(line: string): void {
  process.stdout.write(`[test-host] ${line}\n`);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function run(): Promise<void> {
  const ext = vscode.extensions.getExtension(EXTENSION_ID);
  if (!ext) throw new Error(`extension ${EXTENSION_ID} not found`);

  const before = handleCounts();
  await ext.activate();
  if (!ext.isActive) throw new Error("extension did not activate");
  log("activated");

  const contributed = (ext.packageJSON as { contributes: { commands: Array<{ command: string }> } }).contributes.commands.map(
    (c) => c.command,
  );
  const registered = new Set(await vscode.commands.getCommands(true));
  const missing = contributed.filter((c) => !registered.has(c));
  if (missing.length > 0) throw new Error(`contributed but not registered: ${missing.join(", ")}`);
  log(`all ${contributed.length} contributed commands are registered`);

  const provider = vscode.workspace.getConfiguration("solanaPilot").get<string>("provider");
  if (provider !== "mock") throw new Error(`expected the pre-seeded mock provider, got ${provider}`);
  await vscode.commands.executeCommand("solanaPilot.showLogs");
  log("Show Logs ran");
  await vscode.commands.executeCommand("solanaPilot.testConnection");
  log("Test Connection (mock) ran");

  // Let background start-up work (prerequisite checks) finish, then deactivate.
  await sleep(5000);
  const mainUrl = pathToFileURL(path.join(ext.extensionPath, "out", "extension.js")).href;
  const mod = (await import(mainUrl)) as { deactivate?: () => void };
  if (typeof mod.deactivate !== "function") throw new Error("extension exports no deactivate()");
  mod.deactivate();
  await sleep(1000);

  const after = handleCounts();
  const leaked = ["ChildProcess", "Socket", "Server"]
    .map((k) => ({ k, extra: (after[k] ?? 0) - (before[k] ?? 0) }))
    .filter((x) => x.extra > 0);
  log(`handles before=${JSON.stringify(before)} after=${JSON.stringify(after)}`);
  const getHandles = (process as unknown as { _getActiveHandles?: () => object[] })._getActiveHandles;
  for (const h of getHandles ? getHandles.call(process) : []) {
    const cp = h as { constructor?: { name?: string }; spawnfile?: string; spawnargs?: string[]; pid?: number };
    if (cp.constructor?.name === "ChildProcess") log(`child process pid=${cp.pid} ${cp.spawnfile} ${(cp.spawnargs ?? []).join(" ")}`);
  }
  if (leaked.length > 0) {
    throw new Error(`open handles after deactivate: ${leaked.map((l) => `${l.k}+${l.extra}`).join(", ")}`);
  }
  log("no extra child processes/sockets after deactivate");
}
