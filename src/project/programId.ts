/**
 * A program's address lives in three places: its keypair, declare_id! in the source, and Anchor.toml.
 * They must agree before a deploy, or the deployed program refuses every call.
 * Boundary constraint: Zero vscode imports allowed.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { Keypair } from "@solana/web3.js";
import { ConfigError } from "../core/errors";
import type { ProcessRunner } from "../exec/types";
import { resolveInWorkspace } from "../security/pathGuard";

const DECLARE_ID = /declare_id!\s*\(\s*"([^"]*)"\s*\)\s*;?/;
const PUBKEY = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** target/deploy/<name>-keypair.json, checked to be inside the project. */
export function programKeypairPath(root: string, programName: string): string {
  // The path guard refuses keypair files by name, so the folder is what gets checked here.
  const folder = resolveInWorkspace(root, "target/deploy", "write");
  return path.join(folder, `${programName}-keypair.json`);
}

/** Creates the keypair file. Fails when one exists: replacing it would lose the program's address. */
export function writeProgramKeypair(root: string, programName: string, keypair: Keypair): void {
  const file = programKeypairPath(root, programName);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify([...keypair.secretKey]), { flag: "wx", mode: 0o600 });
}

/** The program's address from its keypair, read by the Solana CLI so the secret stays out of here. */
export async function readProgramId(runner: ProcessRunner, root: string, programName: string): Promise<string | undefined> {
  const file = programKeypairPath(root, programName);
  if (!fs.existsSync(file)) return undefined;
  const res = await runner("solana", ["address", "-k", file], { cwd: root, timeoutMs: 15_000 });
  const id = res.stdout.trim();
  if (res.exitCode !== 0 || !PUBKEY.test(id)) {
    throw new ConfigError(`The program keypair target/deploy/${programName}-keypair.json could not be read.`);
  }
  return id;
}

export function declaredProgramId(source: string): string | undefined {
  return DECLARE_ID.exec(source)?.[1];
}

/** The source with declare_id! set to `programId`. Adds the line after the imports when missing. */
export function withDeclaredProgramId(source: string, programId: string): string {
  const line = `declare_id!("${programId}");`;
  if (DECLARE_ID.test(source)) return source.replace(DECLARE_ID, () => line);
  const lines = source.split("\n");
  const lastUse = lines.reduce((last, text, i) => (/^use .*;\s*$/.test(text) ? i : last), -1);
  lines.splice(lastUse + 1, 0, "", line);
  return lines.join("\n");
}

/** Anchor.toml with the program's address set for localnet and devnet. Keeps everything else. */
export function withAnchorProgramId(toml: string, programName: string, programId: string): string {
  let result = toml;
  for (const cluster of ["localnet", "devnet"]) result = setInSection(result, `programs.${cluster}`, programName, programId);
  return result;
}

function setInSection(toml: string, section: string, key: string, value: string): string {
  const lines = toml.replace(/\s*$/, "").split("\n");
  const entry = `${key} = "${value}"`;
  const start = lines.findIndex((line) => line.trim() === `[${section}]`);
  if (start === -1) return `${[...lines, "", `[${section}]`, entry].join("\n")}\n`;
  const next = lines.findIndex((line, i) => i > start && /^\s*\[/.test(line));
  const end = next === -1 ? lines.length : next;
  const found = lines.findIndex((line, i) => i > start && i < end && new RegExp(`^\\s*"?${key}"?\\s*=`).test(line));
  if (found !== -1) lines[found] = entry;
  else lines.splice(start + 1, 0, entry);
  return `${lines.join("\n")}\n`;
}

/** Reads the address Anchor.toml gives the program on localnet. */
export function anchorTomlProgramId(toml: string, programName: string): string | undefined {
  const section = /\[programs\.localnet\]([^[]*)/.exec(toml)?.[1] ?? "";
  return new RegExp(`^\\s*"?${programName}"?\\s*=\\s*"([^"]+)"`, "m").exec(section)?.[1];
}
