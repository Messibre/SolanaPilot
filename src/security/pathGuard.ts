/**
 * Path guard for workspace file access.
 * Strictly adheres to Agent.md §10.
 * Zero vscode imports allowed.
 */

import * as fs from "node:fs";
import path from "node:path";
import { ToolRefusedError } from "../core/errors";

export type FileMode = "read" | "write";

export interface PathGuardOptions {
  realpathSync?: (p: string) => string;
}

const MAX_PATH_LENGTH = 1024;

/** Folders whose files run code or change settings when a tool opens the project. */
const WRITE_DENIED_FOLDERS = new Set([
  "node_modules", ".cargo", ".vscode", ".vscode-insiders", ".cursor", ".idea", ".fleet",
  ".github", ".gitlab", ".circleci", ".husky", ".devcontainer", ".yarn", ".claude",
]);

/** Files that run code or redirect tools. No Solana program needs an AI to write them. */
const WRITE_DENIED_FILES = new Set([
  "build.rs", ".npmrc", ".yarnrc", ".yarnrc.yml", ".pnpmfile.cjs", ".gitmodules", ".gitattributes",
  ".gitconfig", ".envrc", "rust-toolchain", "rust-toolchain.toml", "rustfmt.toml", ".rustfmt.toml",
  "clippy.toml", ".gitlab-ci.yml", "makefile", "justfile", ".mocharc.js", ".mocharc.cjs",
  ".mocharc.json", ".mocharc.yml", ".mocharc.yaml", ".pre-commit-config.yaml", "lefthook.yml",
]);

/** Reasons that hold for reading and writing: secrets, git internals, and names Windows aliases. */
function deniedAlways(name: string, mode: FileMode): string | null {
  if (name === ".git") return "Access to .git directory is prohibited";
  if (name === ".ssh") return "Access to .ssh directory is prohibited";
  if (name === "id.json") return "Access to id.json (Solana default keypair) is prohibited";
  if (name.includes("keypair") && name.endsWith(".json")) return "Access to keypair files is prohibited";
  if (/\.(pem|key|p12|pfx)$/.test(name)) return "Access to private key files is prohibited";
  if (name.startsWith(".env")) {
    if (mode === "read" && name === ".env.example") return null;
    return "Access to .env files (except .env.example on read) is prohibited";
  }
  return null;
}

/**
 * Checks one path segment. Windows treats `.git.`, `.git ` and `GIT~1` as `.git`, and `x:stream` as a
 * hidden stream of x, so those spellings are normalized or refused on every platform.
 */
function isDeniedSegment(segment: string, mode: FileMode): string | null {
  const name = segment.toLowerCase().replace(/[. ]+$/, "");
  if (name === "") return null;
  if (segment.includes(":")) return "Paths with ':' are prohibited";
  if (/~\d+(\.|$)/.test(name)) return "Windows short file names are prohibited";

  const always = deniedAlways(name, mode);
  if (always) return always;
  if (mode === "read") return null;
  if (name === "node_modules") return "Writing to node_modules is prohibited";
  if (WRITE_DENIED_FOLDERS.has(name) || WRITE_DENIED_FILES.has(name) || name.endsWith(".code-workspace")) {
    return `Writing to '${segment}' is prohibited: it can run code or change settings`;
  }
  return null;
}

function normalizePathForComparison(p: string): string {
  const resolved = path.resolve(p);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function isInside(root: string, target: string): boolean {
  const normRoot = normalizePathForComparison(root);
  const normTarget = normalizePathForComparison(target);
  const prefix = normRoot.endsWith(path.sep) ? normRoot : normRoot + path.sep;
  return normTarget === normRoot || normTarget.startsWith(prefix);
}

/** Real path of `target`; when it does not exist yet, of its nearest existing parent plus the rest. */
function realpathOfNearest(target: string, realpath: (p: string) => string): string {
  const missing: string[] = [];
  let current = target;
  for (;;) {
    try {
      return path.join(realpath(current), ...missing);
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        throw new ToolRefusedError(`Could not check the real location of '${target}'`, err);
      }
      if (isBrokenLink(current)) {
        throw new ToolRefusedError(`Symlink '${current}' points to a missing file`);
      }
      const parent = path.dirname(current);
      if (parent === current) return target;
      missing.unshift(path.basename(current));
      current = parent;
    }
  }
}

/** A dangling link looks like a missing file, but writing to it creates the file it points at. */
function isBrokenLink(p: string): boolean {
  try {
    return fs.lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

function assertSegmentsAllowed(relative: string, mode: FileMode, prefix = ""): void {
  for (const segment of relative.split(/[/\\]/)) {
    const reason = isDeniedSegment(segment, mode);
    if (reason) throw new ToolRefusedError(prefix + reason);
  }
}

/**
 * Resolves a candidate path within the workspace root. Refuses paths that leave it, directly or
 * through a link, and paths on the deny list. Throws ToolRefusedError.
 *
 * @returns Absolute path, not link-resolved.
 */
export function resolveInWorkspace(
  root: string,
  candidate: string,
  mode: FileMode,
  options: PathGuardOptions = {},
): string {
  if (typeof candidate !== "string" || !candidate.trim()) {
    throw new ToolRefusedError("Candidate path must be a non-empty string");
  }
  if (candidate.includes("\0")) {
    throw new ToolRefusedError("Null bytes in path are prohibited");
  }
  if (candidate.length > MAX_PATH_LENGTH) {
    throw new ToolRefusedError(`Path length exceeds maximum allowed limit of ${MAX_PATH_LENGTH} characters`);
  }

  const resolvedRoot = path.resolve(root);
  // Models write both separators; on POSIX a backslash would otherwise become part of a file name.
  const unified = candidate.replace(/\\/g, path.sep);
  const resolvedPath = path.resolve(resolvedRoot, unified);
  if (!isInside(resolvedRoot, resolvedPath)) {
    throw new ToolRefusedError(`Path '${candidate}' escapes the workspace root`);
  }
  assertSegmentsAllowed(path.relative(resolvedRoot, resolvedPath), mode);

  const realpath = options.realpathSync ?? fs.realpathSync.native;
  const realRoot = realpathOfNearest(resolvedRoot, realpath);
  const realTarget = realpathOfNearest(resolvedPath, realpath);
  if (!isInside(realRoot, realTarget)) {
    throw new ToolRefusedError(`Symlink target '${realTarget}' escapes the workspace root`);
  }
  assertSegmentsAllowed(path.relative(realRoot, realTarget), mode, "Symlink target touches restricted path: ");
  return resolvedPath;
}
