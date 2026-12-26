/**
 * The one function that writes project files. Checks every path first, then writes, so a refused file
 * means nothing was written. Each file is replaced in one step and links are never followed.
 * Boundary constraint: Zero vscode imports allowed.
 */

import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { ToolRefusedError } from "../core/errors";
import { resolveInWorkspace } from "./pathGuard";

export interface FileToWrite {
  path: string;
  content: string;
}

export const MAX_WRITE_BYTES = 1_000_000;

function assertWritableTarget(fullPath: string, shown: string): void {
  const stat = fs.lstatSync(fullPath, { throwIfNoEntry: false });
  if (stat && !stat.isFile()) {
    throw new ToolRefusedError(`Refusing to write '${shown}': it is ${stat.isSymbolicLink() ? "a link" : "not a regular file"}`);
  }
}

function writeOne(root: string, file: FileToWrite): void {
  // Checked again right before the write: the folder may have changed since the first check.
  const fullPath = resolveInWorkspace(root, file.path, "write");
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  assertWritableTarget(resolveInWorkspace(root, file.path, "write"), file.path);

  const temp = path.join(path.dirname(fullPath), `.solanapilot-${randomBytes(8).toString("hex")}.tmp`);
  try {
    // "wx" fails if the name exists, so it can never write through a planted link.
    fs.writeFileSync(temp, file.content, { encoding: "utf8", flag: "wx" });
    fs.renameSync(temp, fullPath);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

/** Writes all files inside `root`, or throws ToolRefusedError before writing any of them. */
export function safeWriteFiles(root: string, files: readonly FileToWrite[]): void {
  for (const file of files) {
    if (Buffer.byteLength(file.content, "utf8") > MAX_WRITE_BYTES) {
      throw new ToolRefusedError(`File too large: ${file.path} exceeds ${MAX_WRITE_BYTES} bytes`);
    }
    assertWritableTarget(resolveInWorkspace(root, file.path, "write"), file.path);
  }
  for (const file of files) writeOne(root, file);
}

/** Current text of a workspace file, or undefined when it does not exist. */
export function readWorkspaceFile(root: string, relativePath: string): string | undefined {
  const fullPath = resolveInWorkspace(root, relativePath, "read");
  try {
    return fs.readFileSync(fullPath, "utf8");
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new ToolRefusedError(`Could not read '${relativePath}'`, err);
  }
}
