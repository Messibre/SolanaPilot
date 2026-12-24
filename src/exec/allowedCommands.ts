/**
 * The complete list of external commands SolanaPilot may run, with the exact shape of their
 * arguments. The process runner refuses everything else, so no caller (and no model output) can add
 * a flag such as `--config build.rustc-wrapper=…`, which would run any program.
 * Boundary constraint: Zero vscode imports allowed.
 */

import * as path from "node:path";
import { ToolRefusedError } from "../core/errors";

type ArgRule = string | RegExp;

const PROGRAM = /^[a-z][a-z0-9_]{0,49}$/;
/** A value, never a flag. Values are passed as one argument without a shell. */
const VALUE = /^(?!-)[^\0\r\n]{1,1024}$/;
const RPC_URL = /^https?:\/\/[^\s]{1,1000}$/;
const SOL_AMOUNT = /^\d{1,3}(\.\d{1,9})?$/;
const PORT = /^\d{2,5}$/;
const PUBKEY = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const VERSION_TOOLS = ["cargo", "rustc", "anchor", "solana", "node", "npm", "solana-test-validator"];

const COMMANDS: Record<string, ArgRule[][]> = {
  cargo: [["check"]],
  anchor: [["build"], ["build", "-p", PROGRAM]],
  solana: [
    ["config", "get"],
    ["address", "-k", VALUE],
    ["airdrop", SOL_AMOUNT, PUBKEY, "--url", RPC_URL, "--config", VALUE],
    [
      "program", "deploy", VALUE,
      "--program-id", VALUE,
      "--keypair", VALUE,
      "--fee-payer", VALUE,
      "--upgrade-authority", VALUE,
      "--url", RPC_URL,
      "--config", VALUE,
      "--commitment", "confirmed",
      "--use-rpc",
      "--output", "json",
    ],
  ],
  "solana-test-validator": [
    [
      "--quiet", "--reset",
      "--ledger", VALUE,
      "--rpc-port", PORT,
      "--faucet-port", PORT,
      "--gossip-port", PORT,
      "--dynamic-port-range", /^\d{2,5}-\d{2,5}$/,
      "--mint", PUBKEY,
      "--upgradeable-program", PUBKEY, VALUE, PUBKEY,
    ],
  ],
  npm: [
    // Install scripts of packages never run: they would run code nobody reviewed.
    ["install", "--ignore-scripts", "--no-audit", "--no-fund"],
  ],
  node: [
    [/node_modules[\\/]ts-mocha[\\/]bin[\\/]ts-mocha$/, "-p", "tsconfig.json", "--timeout", /^\d{4,7}$/, "--no-config", "--reporter", "json", "--reporter-option", /^output=[^\0\r\n,]{1,1000}report-\d{1,3}\.json$/, /^tests[\\/][A-Za-z0-9_./\\-]+\.ts$/],
  ],
};

function matches(rule: ArgRule[], args: readonly string[]): boolean {
  return (
    rule.length === args.length &&
    rule.every((expected, i) =>
      typeof expected === "string" ? expected === args[i] : expected.test(args[i])
    )
  );
}

/** Throws ToolRefusedError unless `file args…` is one of the known commands. */
export function assertAllowedCommand(file: string, args: readonly string[]): void {
  if (VERSION_TOOLS.includes(file) && args.length === 1 && args[0] === "--version") return;
  const rules = Object.hasOwn(COMMANDS, file) ? COMMANDS[file] : [];
  if (rules.some((rule) => matches(rule, args))) return;
  const shown = [path.basename(file), ...args].join(" ").slice(0, 200);
  throw new ToolRefusedError(`SolanaPilot does not run this command: ${shown}`);
}
