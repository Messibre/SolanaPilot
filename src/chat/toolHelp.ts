/** What to do about each missing tool. The page only names a tool; the link is chosen here. */

import { z } from "zod";
import type { ToolCheck } from "../exec/toolCheck";
import { ANCHOR_VERSION } from "../core/toolchain";

const ANCHOR_GUIDE = "https://www.anchor-lang.com/docs/installation";
const SOLANA_GUIDE = "https://docs.anza.xyz/cli/install";
const NODE_GUIDE = "https://nodejs.org/en/download";

interface Help {
  /** Where the tool comes from, or which other tool brings it along. */
  text: string;
  url: string;
  /** Can be pasted into a terminal once the tools above it are there. */
  command?: string;
}

/** In the order they have to be installed. */
const HELP = {
  Rust: { text: "Compiles your program.", url: "https://rustup.rs" },
  "Solana CLI": { text: "Deploys your program and holds your test wallet.", url: SOLANA_GUIDE },
  "Solana test validator": { text: "Runs the tests on this computer. It comes with the Solana CLI.", url: SOLANA_GUIDE },
  Anchor: { text: "Builds Solana programs. Its guide also covers Rust and Solana.", url: ANCHOR_GUIDE, command: `avm install ${ANCHOR_VERSION}` },
  "Node.js": { text: "Runs the tests and the web app.", url: NODE_GUIDE },
  npm: { text: "Downloads the test packages. It comes with Node.js.", url: NODE_GUIDE },
} as const satisfies Record<string, Help>;

type ToolName = keyof typeof HELP;
export const ToolNameSchema = z.enum(Object.keys(HELP) as [ToolName, ...ToolName[]]);

export interface ToolStatus extends ToolCheck {
  help?: string;
  command?: string;
}

/** Adds what the tool is for and how to get it. A tool that works needs neither. */
export function withHelp(tool: ToolCheck): ToolStatus {
  const name = ToolNameSchema.safeParse(tool.name);
  if (tool.ok || !name.success) return tool;
  const help: Help = HELP[name.data];
  // "avm" comes with Anchor, so the command only helps when a wrong version is installed.
  const isWrongVersion = help.command !== undefined && tool.text !== "not installed";
  return { ...tool, help: help.text, command: isWrongVersion ? help.command : undefined };
}

export function toolUrl(tool: ToolName): string {
  return HELP[tool].url;
}

export function toolNote(platform: NodeJS.Platform): string {
  const restart = "After installing, restart VS Code so that it finds the new tools.";
  return platform === "win32" ? `On Windows, the Solana tools need WSL. Install WSL first, then open your folder in it. ${restart}` : restart;
}
