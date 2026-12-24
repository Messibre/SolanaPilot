/**
 * Plan, code, preview, write. Nothing is written before the user's yes.
 * Boundary constraint: Zero vscode imports allowed.
 */

import { Keypair } from "@solana/web3.js";
import { isDemo } from "../ai/providers/demo";
import { ConfigError, DomainRefusalError, ToolCrashedError } from "../core/errors";
import { readProgramId, writeProgramKeypair } from "../project/programId";
import { formatSources, listPrograms, prepareProgramFiles, readProgramDescription, readProgramSources, type FileChange } from "../project/project";
import { readWorkspaceFile, safeWriteFiles } from "../security/safeWrite";
import { DeclinedError, type RunContext } from "./runContext";
import { generateStage } from "./stages/generate";
import { planStage, type PlanOutput } from "./stages/plan";

/** Finds the program meant by the user: named in the text, or `wanted` from the last run, or the only one. */
export function chooseProgram(root: string, prompt: string, wanted?: string): string {
  const programs = listPrograms(root);
  if (programs.length === 0) {
    throw new ConfigError('There is no Anchor program in this folder yet. Describe one first, for example "Create a counter program".');
  }
  const named = programs.filter((name) => new RegExp(`\\b${name}\\b`, "i").test(prompt));
  if (named.length === 1) return named[0];
  if (wanted && programs.includes(wanted)) return wanted;
  if (programs.length === 1) return programs[0];
  throw new ConfigError(`This folder has more than one program: ${programs.join(", ")}. Say which one you mean.`);
}

export async function openExistingProgram(context: RunContext): Promise<void> {
  const { state, root, services } = context;
  state.programName = chooseProgram(root, context.prompt, context.programName);
  state.description = readProgramDescription(root, state.programName) ?? "";
  // Without a keypair yet, the build creates one; the id check after the build then applies.
  state.programId = (await readProgramId(services.runner, root, state.programName)) ?? "";
}

export async function planAndWrite(context: RunContext): Promise<void> {
  const { root, client, signal, state, prompt } = context;
  if (context.intent === "change" && isDemo(client)) {
    throw new DomainRefusalError("The demo cannot change a program. It has no AI and always builds the same counter. Choose an AI and add a key to change your program.");
  }
  const existingName = context.intent === "change" ? chooseProgram(root, prompt, context.programName) : undefined;
  const sources = existingName ? formatSources(readProgramSources(root, existingName)) : undefined;

  context.step("plan", "running", "Planning the program");
  const plan = await planStage({
    client,
    userPrompt: prompt,
    taken: isDemo(client) ? [] : listPrograms(root),
    existing: existingName && sources ? { programName: existingName, sources } : undefined,
    signal,
  });
  checkPlannedName(context, plan, existingName);
  state.programName = plan.programName;
  state.description = plan.description;
  context.host.emit({ type: "plan", plan });
  context.step("plan", "done", isDemo(client) ? `${plan.programName}, the demo's fixed example` : plan.programName);

  context.goTo("GENERATE");
  context.step("files", "running", "Writing the code");
  const generated = await generateStage({ client, workspaceRoot: root, plan, existingSources: sources, userPrompt: prompt, signal });

  context.goTo("VALIDATE");
  const existingId = await readProgramId(context.services.runner, root, plan.programName);
  const keypair = existingId ? undefined : Keypair.generate();
  const programId = existingId ?? keypair?.publicKey.toBase58() ?? "";
  const files = prepareProgramFiles({
    root,
    programName: plan.programName,
    description: plan.description,
    programId,
    sources: generated.files,
  });

  context.goTo("WRITE");
  await writeAfterApproval(context, files, "write");
  if (keypair) writeProgramKeypair(root, plan.programName, keypair);
  state.programId = programId;
  context.step("files", "done", files.length === 0 ? "No file had to change" : `${files.length} ${files.length === 1 ? "file" : "files"} written`);
  context.goTo("BUILD");
}

function checkPlannedName(context: RunContext, plan: PlanOutput, existingName?: string): void {
  if (existingName && plan.programName !== existingName) {
    throw new ConfigError(`The AI renamed the program to "${plan.programName}". A change must keep the name "${existingName}". Try again.`);
  }
  // The demo always builds the same program, so building it again goes on with the one in the folder.
  if (!existingName && !isDemo(context.client) && listPrograms(context.root).includes(plan.programName)) {
    throw new ConfigError(
      `A program named "${plan.programName}" already exists in this folder. Ask to change it, or ask for a new program with another name.`,
    );
  }
}

export async function writeAfterApproval(context: RunContext, files: FileChange[], kind: "write" | "tests"): Promise<void> {
  if (files.length === 0) return;
  if (!(await context.ask({ kind, files }))) throw new DeclinedError("You did not approve the files, so they were not written.");
  writeFiles(context, files);
}

/** Writes what the user saw, and only if the files on disk are still the ones they were compared with. */
export function writeShownFiles(root: string, files: FileChange[]): void {
  for (const file of files) {
    if (readWorkspaceFile(root, file.path) !== file.before) {
      throw new ToolCrashedError(`${file.path} changed while you were looking at the preview. Nothing was written. Run it again.`);
    }
  }
  safeWriteFiles(root, files.map((file) => ({ path: file.path, content: file.after })));
}

export function writeFiles(context: RunContext, files: FileChange[]): void {
  try {
    writeShownFiles(context.root, files);
  } catch (err: unknown) {
    // A full disk can stop it halfway, and the user is told exactly what was written.
    remember(context, files.filter((file) => isOnDisk(context.root, file)));
    throw err;
  }
  remember(context, files);
  context.host.emit({ type: "filesWritten", paths: files.map((file) => file.path) });
}

function remember(context: RunContext, files: FileChange[]): void {
  context.state.filesWritten = [...new Set([...context.state.filesWritten, ...files.map((file) => file.path)])];
}

function isOnDisk(root: string, file: FileChange): boolean {
  try {
    return readWorkspaceFile(root, file.path) === file.after;
  } catch {
    return false; // A refused path cannot have been written.
  }
}
