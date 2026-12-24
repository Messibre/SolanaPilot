/**
 * Reads the Anchor project in a folder and works out the complete set of file changes a generated
 * program needs, so the user sees all of them before anything is written.
 * Boundary constraint: Zero vscode imports allowed.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { ConfigError } from "../core/errors";
import { resolveInWorkspace } from "../security/pathGuard";
import { readWorkspaceFile, type FileToWrite } from "../security/safeWrite";
import { withAnchorProgramId, withDeclaredProgramId } from "./programId";
import { anchorToml, CARGO_WORKSPACE, GITIGNORE, packageJson, programCargoToml, TEST_DEPENDENCIES, TSCONFIG } from "./templates";

export interface FileChange {
  path: string;
  /** undefined = the file is new. */
  before?: string;
  after: string;
  /** Shown to the user: what this file can do on their computer. */
  warning?: string;
}

const PROGRAM_NAME = /^[a-z][a-z0-9_]*$/;
const MAX_SOURCE_FILES = 100;

export function listPrograms(root: string): string[] {
  const folder = resolveInWorkspace(root, "programs", "read");
  if (!fs.existsSync(folder)) return [];
  return fs
    .readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && PROGRAM_NAME.test(entry.name))
    .filter((entry) => fs.existsSync(path.join(folder, entry.name, "Cargo.toml")))
    .map((entry) => entry.name)
    .sort();
}

/** All Rust sources of a program as they are on disk now. Links are not followed. */
export function readProgramSources(root: string, programName: string): FileToWrite[] {
  const files: FileToWrite[] = [];
  const visit = (relative: string): void => {
    for (const entry of fs.readdirSync(resolveInWorkspace(root, relative, "read"), { withFileTypes: true })) {
      const child = `${relative}/${entry.name}`;
      if (entry.isDirectory()) visit(child);
      else if (entry.isFile() && entry.name.endsWith(".rs") && files.length < MAX_SOURCE_FILES) {
        files.push({ path: child, content: readWorkspaceFile(root, child) ?? "" });
      }
    }
  };
  const folder = `programs/${programName}/src`;
  if (fs.existsSync(resolveInWorkspace(root, folder, "read"))) visit(folder);
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

/** The program's one-line description from its Cargo.toml. */
export function readProgramDescription(root: string, programName: string): string | undefined {
  const toml = readWorkspaceFile(root, `programs/${programName}/Cargo.toml`) ?? "";
  const quoted = /^description\s*=\s*("(?:[^"\\]|\\.)*")/m.exec(toml)?.[1];
  if (!quoted) return undefined;
  try {
    return JSON.parse(quoted) as string;
  } catch {
    return undefined;
  }
}

/** Tests of this program from an earlier run: files in tests/ that name it. Empty when they could not run. */
export function listTestFiles(root: string, programName: string): string[] {
  const folder = path.join(root, "tests");
  if (!fs.existsSync(folder) || !["package.json", "tsconfig.json"].every((file) => fs.existsSync(path.join(root, file)))) return [];
  return fs
    .readdirSync(folder, { recursive: true, encoding: "utf8" })
    .map((file) => `tests/${file.split(path.sep).join("/")}`)
    .filter((file) => file.endsWith(".ts") && new RegExp(`\\b${programName}\\b`).test(`${file} ${readWorkspaceFile(root, file) ?? ""}`))
    .sort();
}

/** Text of several files for a prompt, each under its path. */
export function formatSources(files: readonly FileToWrite[]): string {
  return files.map((file) => `// FILE: ${file.path}\n${file.content}`).join("\n\n");
}

export function toChanges(root: string, files: readonly FileToWrite[]): FileChange[] {
  return files
    .map((file) => ({ path: file.path, before: readWorkspaceFile(root, file.path), after: file.content }))
    .filter((change) => change.before !== change.after);
}

const WARNINGS: Record<string, string> = {
  "Anchor.toml": "Settings for the Anchor build tool.",
  "Cargo.toml": "Tells Rust which packages to download and compile.",
  "package.json": "Lists the npm packages the tests download.",
};

function warn(change: FileChange): FileChange {
  const warning = WARNINGS[path.posix.basename(change.path)];
  return warning ? { ...change, warning } : change;
}

export interface PrepareProgramInput {
  root: string;
  programName: string;
  description: string;
  programId: string;
  sources: readonly FileToWrite[];
}

/** The generated sources plus the project files they need. Existing project files keep their content. */
export function prepareProgramFiles(input: PrepareProgramInput): FileChange[] {
  const { root, programName, programId } = input;
  const crate = `programs/${programName}`;
  const read = (file: string): string | undefined => readWorkspaceFile(root, file);
  const usesSpl = input.sources.some((file) => /\banchor_spl\b/.test(file.content));

  const sources = input.sources.map((file) =>
    file.path === `${crate}/src/lib.rs` ? { ...file, content: withDeclaredProgramId(file.content, programId) } : file,
  );
  const toml = read("Anchor.toml");
  const files: FileToWrite[] = [
    ...sources,
    { path: `${crate}/Cargo.toml`, content: programManifest(read(`${crate}/Cargo.toml`), input, usesSpl) },
    { path: "Cargo.toml", content: workspaceManifest(read("Cargo.toml"), crate) },
    { path: "Anchor.toml", content: toml ? withAnchorProgramId(toml, programName, programId) : anchorToml(programName, programId) },
    { path: ".gitignore", content: read(".gitignore") ?? GITIGNORE },
  ];
  return toChanges(root, files).map(warn);
}

function programManifest(existing: string | undefined, input: PrepareProgramInput, usesSpl: boolean): string {
  if (!existing) return programCargoToml(input.programName, input.description, usesSpl);
  if (usesSpl && !/^\s*anchor-spl\b/m.test(existing)) {
    throw new ConfigError(`This change needs anchor-spl. Add it to programs/${input.programName}/Cargo.toml, then try again.`);
  }
  return existing;
}

function workspaceManifest(existing: string | undefined, crate: string): string {
  if (!existing) return CARGO_WORKSPACE;
  const members = /\bmembers\s*=\s*\[([^\]]*)\]/.exec(existing)?.[1] ?? "";
  if (/["']programs\/\*["']/.test(members) || members.includes(`"${crate}"`)) return existing;
  throw new ConfigError(
    `The Cargo.toml in this folder does not include "${crate}". Add "programs/*" to its workspace members, or open an empty folder.`,
  );
}

/** The generated tests plus what is needed to run them. */
export function prepareTestFiles(root: string, programName: string, tests: readonly FileToWrite[]): FileChange[] {
  const files: FileToWrite[] = [
    ...tests,
    { path: "package.json", content: testManifest(readWorkspaceFile(root, "package.json"), programName) },
    { path: "tsconfig.json", content: readWorkspaceFile(root, "tsconfig.json") ?? TSCONFIG },
  ];
  return toChanges(root, files).map(warn);
}

function testManifest(existing: string | undefined, programName: string): string {
  if (!existing) return packageJson(programName);
  let pkg: Record<string, unknown>;
  try {
    pkg = JSON.parse(existing) as Record<string, unknown>;
  } catch (err: unknown) {
    throw new ConfigError("The package.json in this folder is not valid JSON.", err);
  }
  const dev = (pkg.devDependencies ?? {}) as Record<string, string>;
  const all = { ...((pkg.dependencies ?? {}) as Record<string, string>), ...dev };
  const missing = Object.entries(TEST_DEPENDENCIES).filter(([name]) => !(name in all));
  if (missing.length === 0) return existing;
  return `${JSON.stringify({ ...pkg, devDependencies: { ...dev, ...Object.fromEntries(missing) } }, null, 2)}\n`;
}
