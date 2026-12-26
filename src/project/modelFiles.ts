/**
 * Which files the AI may supply. Everything else is refused, whatever the path guard would allow.
 * Boundary constraint: Zero vscode imports allowed.
 */

import { ToolRefusedError } from "../core/errors";
import { resolveInWorkspace } from "../security/pathGuard";
import { MAX_WRITE_BYTES, type FileToWrite } from "../security/safeWrite";

export type ModelFileKind = "program" | "tests" | "frontend";

const MAX_FILES = 50;
const FOLDER = "(?:[A-Za-z0-9_][A-Za-z0-9_-]*/)*";

function pattern(kind: ModelFileKind, programName: string): { rule: RegExp; allowed: string } {
  if (kind === "program") {
    return {
      rule: new RegExp(`^programs/${programName}/src/${FOLDER}[A-Za-z0-9_]+\\.rs$`),
      allowed: `Rust files in programs/${programName}/src`,
    };
  }
  if (kind === "tests") {
    return { rule: new RegExp(`^tests/${FOLDER}[A-Za-z0-9_][A-Za-z0-9_.-]*\\.ts$`), allowed: "TypeScript files in tests" };
  }
  return {
    rule: new RegExp(`^app/src/${FOLDER}[A-Za-z0-9_][A-Za-z0-9_.-]*\\.(?:tsx?|css|json|svg)$`),
    allowed: "source files in app/src",
  };
}

/** Throws ToolRefusedError when any file is outside the kind's folder or too large. */
export function assertModelFiles(
  root: string,
  kind: ModelFileKind,
  programName: string,
  files: readonly FileToWrite[],
): void {
  const { rule, allowed } = pattern(kind, programName);
  if (files.length > MAX_FILES) throw new ToolRefusedError(`The AI sent ${files.length} files. The limit is ${MAX_FILES}.`);
  const seen = new Set<string>();
  for (const file of files) {
    if (!rule.test(file.path)) {
      throw new ToolRefusedError(`The AI wanted to write "${file.path}". It may only write ${allowed}. Nothing was written.`);
    }
    // Windows and macOS treat names that differ only in case as one file.
    const key = file.path.toLowerCase();
    if (seen.has(key)) throw new ToolRefusedError(`The AI sent the file "${file.path}" twice. Nothing was written.`);
    seen.add(key);
    if (Buffer.byteLength(file.content, "utf8") > MAX_WRITE_BYTES) {
      throw new ToolRefusedError(`The file "${file.path}" is larger than ${MAX_WRITE_BYTES} bytes. Nothing was written.`);
    }
    resolveInWorkspace(root, file.path, "write");
  }
}
