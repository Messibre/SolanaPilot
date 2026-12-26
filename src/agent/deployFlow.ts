/**
 * The last part of a run: network, wallet, cost, deploy, register. Shows everything first and
 * reports success only after reading the result back from the network.
 * Boundary constraint: Zero vscode imports allowed.
 */

import * as fs from "node:fs";
import { ConfigError, RegistryMissingError, RunCancelledError, classify } from "../core/errors";
import { descriptionSchema, REGISTRY_LIMITS } from "../core/validation";
import { deployProgram, estimateDeploy, LAMPORTS_PER_SOL, requestAirdrop, type ProgramArtifact } from "../deploy/deployRunner";
import type { Chain, DeployEstimate, DeployTarget } from "../deploy/types";
import { programKeypairPath } from "../project/programId";
import { redactString } from "../security/redact";
import { readWorkspaceFile } from "../security/safeWrite";
import type { RegistryService } from "./host";
import type { RunContext } from "./runContext";

/** The faucet gives at most this much per request on devnet. */
const AIRDROP_SOL = 2;

export function formatSol(lamports: number): string {
  return `${(lamports / LAMPORTS_PER_SOL).toFixed(4).replace(/\.?0+$/, "")} SOL`;
}

export async function deployAndRegister(context: RunContext): Promise<void> {
  const { state } = context;
  if (!(await acceptRisks(context))) return;

  let target: DeployTarget;
  let chain: Chain;
  let estimate: DeployEstimate;
  const artifact = artifactOf(context);
  try {
    target = await context.services.resolveTarget(context.signal);
    chain = context.services.createChain(target.rpcUrl);
    estimate = await estimateDeploy(chain, target, artifact);
  } catch (err: unknown) {
    if (err instanceof RunCancelledError || context.intent === "deploy") throw err;
    // The program is finished and good. Only the optional deploy is not possible right now.
    state.note = `Deploying is not possible yet: ${redactString(classify(err).userMessage)}`;
    context.step("deploy", "skipped", state.note);
    return;
  }

  estimate = await fundWallet(context, chain, estimate, artifact);
  const { tests } = state;
  const testState = !tests ? "not run" : tests.failed > 0 ? "failed" : "passed";
  if (!(await context.ask({ kind: "deploy", estimate, tests: testState }))) {
    context.step("deploy", "skipped", "Not deployed. You chose not to");
    return;
  }

  context.goTo("DEPLOY");
  context.step("deploy", "running", `Sending the program to ${target.cluster}`);
  const receipt = await deployProgram({
    target,
    artifact,
    chain,
    runner: (...command) => {
      state.deployStarted = true;
      return context.services.runner(...command);
    },
    cwd: context.root,
    signal: context.signal,
    onOutput: (text) => context.host.emit({ type: "log", step: "deploy", text }),
  });
  state.deployed = { programId: receipt.programId, cluster: target.cluster, signature: receipt.signature };
  context.host.emit({ type: "deployed", ...state.deployed });
  context.step("deploy", "done", `Deployed to ${target.cluster}`);
  await registerAfterDeploy(context, target);
}

/** Serious findings, failed tests and a missing review stop the deploy until the user accepts them. */
async function acceptRisks(context: RunContext): Promise<boolean> {
  const { review, tests, reviewMissing } = context.state;
  const findings = review?.findings.filter((f) => f.severity === "high") ?? [];
  const failedTests = tests?.tests.filter((t) => !t.passed) ?? [];
  if (findings.length === 0 && failedTests.length === 0 && !reviewMissing) return true;
  if (await context.ask({ kind: "override", findings, failedTests, reviewMissing })) return true;
  context.state.note = "The deploy was stopped because of the problems shown.";
  context.step("deploy", "skipped", "Not deployed because of the problems shown");
  return false;
}

function artifactOf(context: RunContext): ProgramArtifact {
  const { programName, programId } = context.state;
  const keypairPath = programKeypairPath(context.root, programName);
  const soPath = keypairPath.replace(/-keypair\.json$/, ".so");
  if (!programId || !fs.existsSync(soPath)) throw new ConfigError(`${programName} is not built yet. Build it first.`);
  return { programName, programId, soPath, keypairPath };
}

async function fundWallet(context: RunContext, chain: Chain, estimate: DeployEstimate, artifact: ProgramArtifact): Promise<DeployEstimate> {
  if (estimate.balanceLamports >= estimate.neededLamports) return estimate;
  const { target } = estimate;
  let current = estimate;
  if (await context.ask({ kind: "airdrop", estimate, sol: AIRDROP_SOL })) {
    context.step("deploy", "running", "Asking the faucet for free test SOL");
    const input = { target, chain, runner: context.services.runner, cwd: context.root, signal: context.signal };
    await requestAirdrop(input, AIRDROP_SOL);
    current = await estimateDeploy(chain, target, artifact);
  }
  if (current.balanceLamports >= current.neededLamports) return current;
  const missing = `Your wallet has ${formatSol(current.balanceLamports)}, and this deploy needs ${formatSol(current.neededLamports)}.`;
  if (target.cluster === "devnet") {
    throw new ConfigError(`${missing} Get free test SOL at https://faucet.solana.com for the address ${target.walletAddress}, then deploy again.`);
  }
  const sol = Math.max(10, Math.ceil(current.neededLamports / LAMPORTS_PER_SOL));
  throw new ConfigError(`${missing} Get more on your local network with this command, then deploy again: solana airdrop ${sol} ${target.walletAddress} --url ${target.rpcUrl}`);
}

/** The program is deployed at this point, so a problem here must not read as a failed deploy. */
async function registerAfterDeploy(context: RunContext, target: DeployTarget): Promise<void> {
  const { state } = context;
  const { openRegistry } = context.services;
  if (!openRegistry) return;
  try {
    await registerProgram(context, target, openRegistry(target));
  } catch (err: unknown) {
    if (err instanceof RunCancelledError) throw err;
    if (err instanceof RegistryMissingError) {
      state.registryMissing = true;
      state.note = "This network has no registry, so the program is not listed. That is normal on a local network.";
      context.step("register", "skipped", "This network has no registry");
      return;
    }
    const reason = redactString(classify(err).userMessage);
    state.note = `It is not in the registry: ${reason} You can try again.`;
    context.step("register", "failed", reason);
  }
}

/** Registers a program that is on the network already, for example after "Not now". */
export async function registerDeployed(context: RunContext): Promise<void> {
  const { state, services } = context;
  if (!services.openRegistry) throw new ConfigError("The registry is not available.");
  context.step("register", "running", "Looking the program up");
  const target = await services.resolveTarget(context.signal);
  const deployed = state.programId ? await services.createChain(target.rpcUrl).programState(state.programId) : undefined;
  if (!deployed) throw new ConfigError(`${state.programName} is not on ${target.cluster} yet. Deploy it first.`);
  if (deployed.upgradeAuthority !== target.walletAddress) {
    throw new ConfigError(`${state.programName} belongs to another wallet on ${target.cluster}, so yours cannot register it.`);
  }
  state.deployed = { programId: state.programId, cluster: target.cluster };
  const registry = services.openRegistry(target);
  const existing = await registry.find(state.programId);
  if (existing?.registeredBy === target.walletAddress) {
    state.registered = { entryAddress: existing.entryAddress };
    context.step("register", "done", "It was in the registry already. Nothing was sent");
    return;
  }
  await registerProgram(context, target, registry);
}

/** The caller has checked that the wallet is the upgrade authority. The registry program checks it again. */
export async function registerProgram(context: RunContext, target: DeployTarget, registry: RegistryService): Promise<void> {
  const { state } = context;
  const { programId } = state;
  const existing = await registry.find(programId);
  const takesOverFrom = existing && existing.registeredBy !== target.walletAddress ? existing.registeredBy : undefined;
  const isUpdate = existing !== undefined && !takesOverFrom;
  const description = descriptionSchema.safeParse(state.description);
  const offer = {
    target,
    programId,
    name: existing && isUpdate ? existing.name : state.programName,
    description: description.success ? description.data : `${state.programName}, built with SolanaPilot`,
    isUpdate,
    takesOverFrom,
    costLamports: await registry.registerCostLamports(existing !== undefined),
  };
  if (!(await context.ask({ kind: "register", offer }))) {
    context.step("register", "skipped", isUpdate ? "The new deployment was not recorded" : "Not registered. You chose not to");
    return;
  }
  if (context.machine.canTransitionTo("REGISTER")) context.goTo("REGISTER");
  context.step("register", "running", isUpdate ? "Recording the new deployment" : "Adding the program to the registry");
  const entry = () => ({ programId, name: offer.name, description: offer.description, instructionCount: countInstructions(context) });
  const result = isUpdate
    ? await registry.recordDeployment(programId)
    : await (takesOverFrom ? registry.takeOver(entry()) : registry.register(entry()));
  state.registered = result;
  context.host.emit({ type: "registered", programId, ...result });
  context.step("register", "done", isUpdate ? "New deployment recorded" : "In the registry");
}

/** From the IDL the build wrote, inside the registry's limits. */
function countInstructions(context: RunContext): number {
  const raw = readWorkspaceFile(context.root, `target/idl/${context.state.programName}.json`);
  if (!raw) throw new ConfigError(`target/idl/${context.state.programName}.json is missing. Build the program again.`);
  const { instructions } = JSON.parse(raw) as { instructions?: unknown[] };
  return Math.min(Math.max(instructions?.length ?? 0, 1), REGISTRY_LIMITS.instructions);
}

