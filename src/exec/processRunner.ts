/**
 * The only place that starts external processes. Known commands only, no shell, a clean environment,
 * live output, and a stop (cancel or time limit) that ends the whole process tree.
 * Boundary constraint: Zero vscode imports allowed.
 */

import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import * as path from "node:path";
import { RunCancelledError, ToolCrashedError } from "../core/errors";
import { redactString } from "../security/redact";
import { assertAllowedCommand } from "./allowedCommands";
import { buildChildEnv } from "./childEnv";
import { resolveExecutable } from "./resolveExecutable";
import type { ProcessResult, ProcessRunner, RunProcessOptions } from "./types";

export const DEFAULT_TIMEOUT_MS = 120_000;
const MAX_CAPTURED_CHARS = 10_000_000;
const KILL_GRACE_MS = 3_000;

/** npm.cmd is a batch file, which Node refuses to start without a shell. Its JavaScript entry runs directly. */
function toSpawnTarget(executable: string, args: string[], platform: NodeJS.Platform): { file: string; args: string[] } {
  if (platform === "win32" && /[\\/]npm\.cmd$/i.test(executable)) {
    const dir = path.win32.dirname(executable);
    return {
      file: path.win32.join(dir, "node.exe"),
      args: [path.win32.join(dir, "node_modules", "npm", "bin", "npm-cli.js"), ...args],
    };
  }
  return { file: executable, args };
}

/** Stops a child and everything it started. Children run in their own process group on POSIX. */
export function killTree(child: ChildProcess, platform: NodeJS.Platform = process.platform): void {
  if (child.pid === undefined) return;
  if (platform === "win32") {
    const root = process.env.SystemRoot ?? "C:\\Windows";
    spawn(path.win32.join(root, "System32", "taskkill.exe"), ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true })
      .on("error", () => child.kill());
    return;
  }
  const group = -child.pid;
  const send = (signal: NodeJS.Signals): void => {
    try {
      process.kill(group, signal);
    } catch {
      child.kill(signal); // The group is already gone.
    }
  };
  send("SIGTERM");
  setTimeout(() => send("SIGKILL"), KILL_GRACE_MS).unref();
}

/** Starts an allowed command and returns the child, for processes that keep running (validator, dev server). */
export function startProcess(file: string, args: string[], options: Pick<RunProcessOptions, "cwd" | "env">): ChildProcess {
  assertAllowedCommand(file, args);
  const env = buildChildEnv(process.env, options.env);
  const executable = resolveExecutable(file, { env, platform: process.platform, workspaceRoot: options.cwd });
  const target = toSpawnTarget(executable, args, process.platform);
  const spawnOptions: SpawnOptions = {
    cwd: options.cwd,
    env,
    shell: false,
    windowsHide: true,
    detached: process.platform !== "win32",
    stdio: ["ignore", "pipe", "pipe"],
  };
  return spawn(target.file, target.args, spawnOptions);
}

function describe(file: string, args: string[]): string {
  return [file, ...args.slice(0, 2)].join(" ");
}

export const runProcess: ProcessRunner = async (file, args, options): Promise<ProcessResult> => {
  if (options.signal?.aborted) throw new RunCancelledError();
  const child = startProcess(file, args, options);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return await new Promise<ProcessResult>((resolve, reject) => {
    const captured = { stdout: "", stderr: "" };
    let stopReason: Error | undefined;
    const stop = (reason: Error): void => {
      stopReason ??= reason;
      killTree(child);
    };
    const onAbort = (): void => stop(new RunCancelledError());
    const timer = setTimeout(
      () => stop(new ToolCrashedError(`'${describe(file, args)}' was stopped after ${Math.round(timeoutMs / 1000)} seconds.`)),
      timeoutMs
    );
    options.signal?.addEventListener("abort", onAbort, { once: true });
    const cleanUp = (): void => {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
    };

    for (const stream of ["stdout", "stderr"] as const) {
      child[stream]?.setEncoding("utf8");
      child[stream]?.on("data", (chunk: string) => {
        captured[stream] = (captured[stream] + chunk).slice(-MAX_CAPTURED_CHARS);
        options.onOutput?.(redactString(chunk));
      });
    }
    child.on("error", (err) => {
      cleanUp();
      reject(stopReason ?? new ToolCrashedError(`Could not start '${file}'.`, err));
    });
    child.on("close", (code, signal) => {
      cleanUp();
      if (stopReason) return reject(stopReason);
      if (code === null) return reject(new ToolCrashedError(`'${describe(file, args)}' was stopped by ${signal ?? "the system"}.`));
      resolve({ ...captured, exitCode: code });
    });
  });
};
