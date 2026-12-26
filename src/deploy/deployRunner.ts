/**
 * Uploads a built program. Uses `solana program deploy` with every choice passed explicitly, instead
 * of `anchor deploy`, which takes the cluster, wallet and hooks from Anchor.toml.
 * Boundary constraint: Zero vscode imports allowed.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { ToolCrashedError, ToolRefusedError } from "../core/errors";
import type { ProcessRunner } from "../exec/types";
import { redactString } from "../security/redact";
import { assertGenesis } from "./target";
import type { Chain, DeployEstimate, DeployReceipt, DeployTarget } from "./types";

const DEPLOY_TIMEOUT_MS = 10 * 60_000;
const PROGRAM_ACCOUNT_BYTES = 36;
const PROGRAM_DATA_HEADER_BYTES = 45;
const BYTES_PER_WRITE = 1_000;
const LAMPORTS_PER_SIGNATURE = 5_000;
export const LAMPORTS_PER_SOL = 1_000_000_000;

export interface ProgramArtifact {
  programName: string;
  programId: string;
  /** Absolute paths. */
  soPath: string;
  keypairPath: string;
}

/** Works out what a deploy needs and refuses one that cannot succeed. Sends nothing. */
export async function estimateDeploy(chain: Chain, target: DeployTarget, artifact: ProgramArtifact): Promise<DeployEstimate> {
  const size = fs.statSync(artifact.soPath).size;
  const existing = await chain.programState(artifact.programId);
  if (existing && existing.upgradeAuthority !== target.walletAddress) {
    throw new ToolRefusedError(
      existing.upgradeAuthority === null
        ? `Program ${artifact.programId} is final and cannot be changed.`
        : `Program ${artifact.programId} belongs to another wallet (${existing.upgradeAuthority}), so yours cannot upgrade it.`
    );
  }
  const storage = await chain.rentLamports(PROGRAM_DATA_HEADER_BYTES + size);
  const programAccount = await chain.rentLamports(PROGRAM_ACCOUNT_BYTES);
  const fees = (Math.ceil(size / BYTES_PER_WRITE) + 3) * LAMPORTS_PER_SIGNATURE;
  const firstDeploy = storage + programAccount + fees;
  return {
    target,
    programName: artifact.programName,
    programId: artifact.programId,
    isUpgrade: existing !== undefined,
    balanceLamports: await chain.balanceLamports(target.walletAddress),
    costLamports: existing ? fees : firstDeploy,
    neededLamports: firstDeploy,
  };
}

/**
 * A private CLI config that names only this target. Without it the CLI would read the user's own
 * config file; its default is mainnet.
 */
export async function withCliConfig<T>(target: DeployTarget, fn: (configPath: string) => Promise<T>): Promise<T> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "solanapilot-cli-"));
  const file = path.join(dir, "config.yml");
  try {
    const lines = {
      json_rpc_url: target.rpcUrl,
      websocket_url: "",
      keypair_path: target.walletPath,
      address_labels: {},
      commitment: "confirmed",
    };
    // JSON strings are valid YAML, which keeps odd characters in paths from changing the file.
    const text = Object.entries(lines).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join("\n");
    fs.writeFileSync(file, `${text}\n`, { mode: 0o600 });
    return await fn(file);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export interface DeployInput {
  target: DeployTarget;
  artifact: ProgramArtifact;
  chain: Chain;
  runner: ProcessRunner;
  cwd: string;
  signal?: AbortSignal;
  onOutput?: (chunk: string) => void;
}

function parseDeployOutput(stdout: string): { programId?: string; signature?: string } {
  try {
    return JSON.parse(stdout.slice(stdout.indexOf("{"))) as { programId?: string; signature?: string };
  } catch {
    return {};
  }
}

/** Deploys, then reads the program back from the network. Throws unless it is really there. */
export async function deployProgram(input: DeployInput): Promise<DeployReceipt> {
  const { target, artifact, chain, runner } = input;
  // The answer behind an address can change between the preview and now, so it is checked again.
  assertGenesis(target.cluster, await chain.genesisHash());

  const res = await withCliConfig(target, (config) =>
    runner(
      "solana",
      [
        "program", "deploy", artifact.soPath,
        "--program-id", artifact.keypairPath,
        "--keypair", target.walletPath,
        "--fee-payer", target.walletPath,
        "--upgrade-authority", target.walletPath,
        "--url", target.rpcUrl,
        "--config", config,
        "--commitment", "confirmed",
        "--use-rpc",
        "--output", "json",
      ],
      { cwd: input.cwd, timeoutMs: DEPLOY_TIMEOUT_MS, signal: input.signal, onOutput: input.onOutput }
    )
  );
  if (res.exitCode !== 0) {
    throw new ToolCrashedError(`The deploy failed: ${redactString(res.stderr || res.stdout).trim().slice(-600)}`);
  }
  const output = parseDeployOutput(res.stdout);
  if (output.programId !== artifact.programId) {
    throw new ToolCrashedError("The deploy finished without naming the expected program ID, so SolanaPilot stopped here.");
  }
  const state = await chain.programState(artifact.programId);
  if (state?.upgradeAuthority !== target.walletAddress) {
    throw new ToolCrashedError(`The deploy command finished, but program ${artifact.programId} was not found on ${target.cluster}.`);
  }
  return { programId: artifact.programId, signature: output.signature };
}

/** Asks the faucet for free test SOL. Returns false when the faucet refuses, which is common on devnet. */
export async function requestAirdrop(input: Omit<DeployInput, "artifact">, sol: number): Promise<boolean> {
  assertGenesis(input.target.cluster, await input.chain.genesisHash());
  const res = await withCliConfig(input.target, (config) =>
    input.runner(
      "solana",
      ["airdrop", String(sol), input.target.walletAddress, "--url", input.target.rpcUrl, "--config", config],
      { cwd: input.cwd, timeoutMs: 90_000, signal: input.signal, onOutput: input.onOutput }
    )
  );
  return res.exitCode === 0;
}
