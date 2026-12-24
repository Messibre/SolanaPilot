/**
 * Finds a tool on PATH and returns its absolute path. Windows looks in the current folder before
 * PATH, so a project could ship its own `anchor.exe`; a tool inside the workspace is never used.
 * Boundary constraint: Zero vscode imports allowed.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { ConfigError } from "../core/errors";

export interface ResolveExecutableOptions {
  env: Record<string, string | undefined>;
  platform: NodeJS.Platform;
  /** Tools under this folder are ignored. */
  workspaceRoot: string;
  isFile?: (file: string) => boolean;
}

function isExecutableFile(file: string): boolean {
  try {
    if (!fs.statSync(file).isFile()) return false;
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export class ToolNotFoundError extends ConfigError {
  constructor(public readonly tool: string) {
    super(`'${tool}' was not found on this computer. Install it, then run "SolanaPilot: Check Tools".`);
    this.name = "ToolNotFoundError";
  }
}

export function resolveExecutable(tool: string, options: ResolveExecutableOptions): string {
  const p = options.platform === "win32" ? path.win32 : path.posix;
  const isFile = options.isFile ?? isExecutableFile;
  const pathKey = Object.keys(options.env).find((k) => k.toUpperCase() === "PATH");
  const dirs = (pathKey ? options.env[pathKey] ?? "" : "").split(p.delimiter);
  const extensions = options.platform === "win32" ? [".exe", ".cmd", ".bat"] : [""];
  const root = p.resolve(options.workspaceRoot);

  for (const raw of dirs) {
    const dir = raw.replace(/^"|"$/g, "");
    if (!p.isAbsolute(dir)) continue;
    const relative = p.relative(root, dir);
    const insideWorkspace = relative === "" || (!relative.startsWith("..") && !p.isAbsolute(relative));
    if (insideWorkspace) continue;
    for (const ext of extensions) {
      const candidate = p.join(dir, tool + ext);
      if (isFile(candidate)) return candidate;
    }
  }
  throw new ToolNotFoundError(tool);
}
