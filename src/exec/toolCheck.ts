/**
 * Checks which of the needed command line tools are installed.
 * Boundary constraint: Zero vscode imports allowed.
 */

import { checkAnchorVersion, parseToolVersion, type SemVer } from "../core/prereqs";
import { MIN_NODE, MIN_RUST, MIN_SOLANA_CLI } from "../core/toolchain";
import { ToolNotFoundError } from "./resolveExecutable";
import type { ProcessRunner } from "./types";

export interface ToolCheck {
  name: string;
  ok: boolean;
  /** The version found, or what is wrong. */
  text: string;
}

const TOOLS = [
  { file: "cargo", name: "Rust", oldest: MIN_RUST },
  { file: "solana", name: "Solana CLI", oldest: MIN_SOLANA_CLI },
  { file: "solana-test-validator", name: "Solana test validator", oldest: MIN_SOLANA_CLI },
  { file: "anchor", name: "Anchor", oldest: undefined },
  { file: "node", name: "Node.js", oldest: MIN_NODE },
  { file: "npm", name: "npm", oldest: undefined },
] as const;

function isOlder(found: SemVer, oldest: string): boolean {
  const [major, minor = 0] = oldest.split(".").map(Number);
  return found.major < major || (found.major === major && found.minor < minor);
}

async function checkOne(runner: ProcessRunner, cwd: string, tool: (typeof TOOLS)[number]): Promise<ToolCheck> {
  try {
    const res = await runner(tool.file, ["--version"], { cwd, timeoutMs: 20_000 });
    if (res.exitCode !== 0) return { name: tool.name, ok: false, text: "found, but it does not start" };
    if (tool.file === "anchor") {
      const anchor = checkAnchorVersion(res.stdout);
      return { name: tool.name, ok: anchor.supported, text: anchor.supported ? anchor.version ?? "" : anchor.warning ?? "wrong version" };
    }
    const found = parseToolVersion(res.stdout.replace(/^v/, ""));
    if (tool.oldest && found?.semver && isOlder(found.semver, tool.oldest)) {
      return { name: tool.name, ok: false, text: `${found.version} is too old. ${tool.oldest} or newer is needed.` };
    }
    return { name: tool.name, ok: true, text: found?.version ?? res.stdout.trim().slice(0, 40) };
  } catch (err: unknown) {
    return { name: tool.name, ok: false, text: err instanceof ToolNotFoundError ? "not installed" : "could not be checked" };
  }
}

export function checkTools(runner: ProcessRunner, cwd: string): Promise<ToolCheck[]> {
  return Promise.all(TOOLS.map((tool) => checkOne(runner, cwd, tool)));
}
