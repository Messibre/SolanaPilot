/**
 * Collects a few project files for the chat, so answers fit the user's code. Files come from inside
 * the workspace only, keys are redacted, and files that try to instruct the AI are left out.
 * Boundary constraint: Zero vscode imports allowed.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { screenForInjection } from "../security/injectionScreen";
import { redactString } from "../security/redact";
import { readWorkspaceFile } from "../security/safeWrite";

const MAX_TOTAL_CHARS = 24_000;
const MAX_FILE_CHARS = 6_000;
const MAX_FILES = 20;
const MAX_ENTRIES = 5_000;
const SKIPPED_FOLDERS = new Set(["node_modules", "target", ".git", "out", "dist", "test-ledger", ".anchor"]);
const SECRET_NAME = /keypair|secret|credential|wallet/i;

export interface WorkspaceContext {
  text: string;
  /** Files left out because their text tries to give the AI instructions. */
  blocked: string[];
}

function wanted(relative: string): boolean {
  const name = path.posix.basename(relative);
  if (name.startsWith(".") || SECRET_NAME.test(name)) return false;
  return name === "Anchor.toml" || name === "Cargo.toml" || /\.(rs|ts|tsx)$/.test(name);
}

function rank(relative: string): number {
  if (relative.endsWith("/src/lib.rs")) return 0;
  if (relative.endsWith(".rs")) return 1;
  return relative.endsWith(".toml") ? 2 : 3;
}

function listFiles(root: string): string[] {
  const found: string[] = [];
  const queue = [""];
  let seen = 0;
  while (queue.length > 0 && seen < MAX_ENTRIES) {
    const folder = queue.shift() ?? "";
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(path.join(root, folder), { withFileTypes: true });
    } catch {
      continue; // A folder that cannot be read adds nothing to the context.
    }
    for (const entry of entries) {
      seen++;
      const relative = folder ? `${folder}/${entry.name}` : entry.name;
      // Links are skipped: isDirectory and isFile are false for them.
      if (entry.isDirectory() && !SKIPPED_FOLDERS.has(entry.name)) queue.push(relative);
      else if (entry.isFile() && wanted(relative)) found.push(relative);
    }
  }
  return found;
}

/** `activeFile` is the workspace-relative path of the file the user has open; it goes first. */
export function buildWorkspaceContext(root: string, activeFile?: string): WorkspaceContext {
  const active = activeFile?.replace(/\\/g, "/");
  const files = listFiles(root).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const ordered = active && files.includes(active) ? [active, ...files.filter((f) => f !== active)] : files;

  const parts: string[] = [];
  const blocked: string[] = [];
  let used = 0;
  for (const file of ordered.slice(0, MAX_FILES)) {
    if (used >= MAX_TOTAL_CHARS) break;
    let content: string;
    try {
      content = readWorkspaceFile(root, file) ?? "";
    } catch {
      continue; // The path guard refuses this file, so the AI does not get it.
    }
    if (screenForInjection(content).flagged) {
      blocked.push(file);
      continue;
    }
    const safe = redactString(content);
    const cut = safe.length > MAX_FILE_CHARS ? `${safe.slice(0, MAX_FILE_CHARS)}\n[cut]` : safe;
    parts.push(`<file path="${file}"${file === active ? ' open="true"' : ""}>\n${cut}\n</file>`);
    used += cut.length;
  }
  return { text: parts.join("\n"), blocked };
}
