/**
 * Build, and fix up to three times. Every fix is shown before it is written.
 * Boundary constraint: Zero vscode imports allowed.
 */

import * as fs from "node:fs";
import { isDemo } from "../ai/providers/demo";
import { ConfigError, ToolCrashedError } from "../core/errors";
import { declaredProgramId, programKeypairPath, readProgramId, withAnchorProgramId, withDeclaredProgramId } from "../project/programId";
import { toChanges } from "../project/project";
import { redactString } from "../security/redact";
import { readWorkspaceFile } from "../security/safeWrite";
import type { BuildProblem } from "./host";
import { DeclinedError, plural, type RunContext } from "./runContext";
import { buildStage, type BuildStageResult } from "./stages/build";
import { fixStage } from "./stages/fix";
import { writeAfterApproval, writeFiles } from "./writeFlow";

export async function buildUntilItWorks(context: RunContext): Promise<void> {
  const { root, services, signal, state, machine } = context;
  if (!(await context.ask({ kind: "runCode", programName: state.programName }))) {
    context.step("build", "skipped", "Not built. You chose not to");
    throw new DeclinedError("You chose not to build. The files stay in your folder and no code was run.");
  }
  const seen = new Map<string, number>();
  for (let attempt = 1; ; attempt++) {
    context.step("build", "running", state.fixRounds === 0 ? "Building with Anchor" : "Building again");
    context.host.emit({ type: "build", attempt, status: "running", problems: [] });
    const build = await buildStage({
      workspaceRoot: root,
      programName: state.programName,
      runner: services.runner,
      signal,
      onOutput: (text) => context.host.emit({ type: "log", step: "build", text }),
    });
    context.host.emit({ type: "build", attempt, status: build.success ? "done" : "failed", problems: problemsOf(build) });
    if (build.success) {
      if (await makeProgramIdsMatch(context)) continue;
      break;
    }
    const signature = build.signature ?? "unknown";
    seen.set(signature, (seen.get(signature) ?? 0) + 1);
    if (build.isDownloadProblem) throw cannotDownload(build);
    if (isDemo(context.client) || !machine.canTransitionTo("FIX") || (seen.get(signature) ?? 0) >= 3) throw cannotBuild(context, build);
    context.goTo("FIX");
    await fixOnce(context, build, (seen.get(signature) ?? 0) > 1);
    context.goTo("BUILD");
  }
  context.step("build", "done", state.fixRounds === 0 ? "Builds without errors" : `Builds after ${plural(state.fixRounds, "fix", "fixes")}`);
}

/** The first few errors. The complete list is in the build output. */
function problemsOf(build: BuildStageResult): BuildProblem[] {
  return build.errors.slice(0, 5).map((error) => ({
    message: redactString(error.message),
    where: error.file && redactString(error.line ? `${error.file}:${error.line}` : error.file),
  }));
}

function cannotBuild(context: RunContext, build: BuildStageResult): ToolCrashedError {
  const first = build.errors[0];
  const where = first?.file ? ` (${first.file}:${first.line ?? "?"})` : "";
  const detail = first ? ` First error: ${first.message}${where}` : ` ${build.stderr.trim().slice(-400)}`;
  const tried = context.state.fixRounds > 0 ? ` after ${plural(context.state.fixRounds, "fix", "fixes")}` : "";
  const demo = isDemo(context.client) ? " The demo cannot fix code. Choose an AI for that." : "";
  return new ToolCrashedError(redactString(`The program does not build${tried}.${detail}${demo}`));
}

/** The code is not the reason, so no fix of the code can help. */
function cannotDownload(build: BuildStageResult): ToolCrashedError {
  const detail = build.errors.map((error) => error.raw).join("\n").slice(0, 500);
  return new ToolCrashedError(redactString(`The build could not download what it needs. Check your internet connection. ${detail}`));
}

async function fixOnce(context: RunContext, build: BuildStageResult, isRepeated: boolean): Promise<void> {
  const { state, machine } = context;
  const round = state.fixRounds + 1;
  context.step("build", "running", `Build failed. Preparing fix ${round} of ${machine.getMaxFixes()}`);
  const files = await fixStage({
    client: context.client,
    workspaceRoot: context.root,
    programName: state.programName,
    errors: build.errors,
    round,
    maxRounds: machine.getMaxFixes(),
    isRepeated,
    signal: context.signal,
  });
  const errors = problemsOf(build).map((problem) => problem.message);
  const approved = await context.ask({ kind: "fix", files, round, maxRounds: machine.getMaxFixes(), errors });
  if (!approved) throw new DeclinedError("You did not approve the fix. The program does not build yet.");
  writeFiles(context, files);
  state.fixRounds = round;
}

/**
 * Checks that declare_id!, Anchor.toml and the keypair name the same address. Proposes the
 * correction when they do not; returns true when files changed and a new build is needed.
 */
async function makeProgramIdsMatch(context: RunContext): Promise<boolean> {
  const { root, services, state } = context;
  const name = state.programName;
  if (!fs.existsSync(programKeypairPath(root, name).replace(/-keypair\.json$/, ".so"))) {
    throw new ToolCrashedError(`The build finished, but target/deploy/${name}.so is missing.`);
  }
  const id = await readProgramId(services.runner, root, name);
  if (!id) throw new ToolCrashedError(`The build finished, but the program keypair target/deploy/${name}-keypair.json is missing.`);
  state.programId = id;

  const libPath = `programs/${name}/src/lib.rs`;
  const lib = readWorkspaceFile(root, libPath);
  const toml = readWorkspaceFile(root, "Anchor.toml");
  if (lib === undefined || toml === undefined) throw new ConfigError(`${lib === undefined ? libPath : "Anchor.toml"} is missing.`);
  const files = toChanges(root, [
    { path: libPath, content: declaredProgramId(lib) === id ? lib : withDeclaredProgramId(lib, id) },
    { path: "Anchor.toml", content: withAnchorProgramId(toml, name, id) },
  ]);
  if (files.length === 0) return false;
  context.host.emit({ type: "notice", text: `The program's address in the code does not match its key. It has to be ${id}.` });
  await writeAfterApproval(context, files, "write");
  return files.some((file) => file.path === libPath);
}
