/**
 * Checks which of the needed command line tools are installed.
 * Boundary constraint: Zero vscode imports allowed.
 */

import { checkAnchorVersion, parseToolVersion } from "../core/prereqs";
import { ToolNotFoundError } from "./resolveExecutable";
import type { ProcessRunner } from "./types";

export interface ToolCheck {
  name: string;
  ok: boolean;
  /** The version found, or what is wrong. */
  text: string;
}

const TOOLS = [
  { file: "cargo", name: "Rust" },
  { file: "solana", name: "Solana CLI" },
  { file: "solana-test-validator", name: "Solana test validator" },
  { file: "anchor", name: "Anchor" },
  { file: "node", name: "Node.js" },
  { file: "npm", name: "npm" },
] as const;

async function checkOne(runner: ProcessRunner, cwd: string, tool: (typeof TOOLS)[number]): Promise<ToolCheck> {
  try {
    const res = await runner(tool.file, ["--version"], { cwd, timeoutMs: 20_000 });
    if (res.exitCode !== 0) return { name: tool.name, ok: false, text: "found, but it does not start" };
    if (tool.file === "anchor") {
      const anchor = checkAnchorVersion(res.stdout);
      return { name: tool.name, ok: anchor.supported, text: anchor.supported ? anchor.version ?? "" : anchor.warning ?? "wrong version" };
    }
    return { name: tool.name, ok: true, text: parseToolVersion(res.stdout.replace(/^v/, ""))?.version ?? res.stdout.trim().slice(0, 40) };
  } catch (err: unknown) {
    return { name: tool.name, ok: false, text: err instanceof ToolNotFoundError ? "not installed" : "could not be checked" };
  }
}

export function checkTools(runner: ProcessRunner, cwd: string): Promise<ToolCheck[]> {
  return Promise.all(TOOLS.map((tool) => checkOne(runner, cwd, tool)));
}
