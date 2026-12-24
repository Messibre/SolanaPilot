/**
 * Run the tests and the security review. Both use the files on disk.
 * Boundary constraint: Zero vscode imports allowed.
 */

import { isDemo } from "../ai/providers/demo";
import { AuthError, DomainRefusalError } from "../core/errors";
import { formatSources, listTestFiles, prepareTestFiles, readProgramSources } from "../project/project";
import { readWorkspaceFile } from "../security/safeWrite";
import type { RunServices } from "./host";
import { plural, type RunContext } from "./runContext";
import { reviewStage, staticReview } from "./stages/review";
import { testStage } from "./stages/test";
import { writeFiles } from "./writeFlow";

/** Before a deploy, tests of an earlier run are run again, so a failed test cannot be forgotten. */
export async function runExistingTests(context: RunContext): Promise<void> {
  const testPaths = listTestFiles(context.root, context.state.programName);
  if (testPaths.length === 0 || !context.services.runTests) {
    context.step("tests", "skipped", "There are no tests for this program");
    return;
  }
  await runTests(context, context.services.runTests, testPaths);
}

export async function testProgram(context: RunContext): Promise<void> {
  const { root, services, state, signal } = context;
  if (!services.runTests) {
    context.step("tests", "skipped", "Tests are not run in this version");
    return;
  }
  context.step("tests", "running", "Writing tests");
  const output = await testStage({
    client: context.client,
    workspaceRoot: root,
    programName: state.programName,
    programCode: formatSources(readProgramSources(root, state.programName)),
    idl: readWorkspaceFile(root, `target/idl/${state.programName}.json`),
    signal,
  });
  const files = prepareTestFiles(root, state.programName, output.testFiles);
  if (files.length > 0 && !(await context.ask({ kind: "tests", files }))) {
    context.step("tests", "skipped", "Tests skipped. You did not approve them");
    return;
  }
  writeFiles(context, files);
  await runTests(context, services.runTests, output.testFiles.map((file) => file.path));
}

async function runTests(context: RunContext, run: NonNullable<RunServices["runTests"]>, testPaths: string[]): Promise<void> {
  const { root, state, signal } = context;
  context.step("tests", "running", "Running the tests on a local network");
  state.tests = await run({
    root,
    programName: state.programName,
    programId: state.programId,
    testPaths,
    signal,
    onOutput: (text) => context.host.emit({ type: "log", step: "tests", text }),
  });
  context.host.emit({ type: "tests", report: state.tests });
  const { passed, failed } = state.tests;
  context.step("tests", failed > 0 ? "failed" : "done", failed > 0 ? `${failed} of ${passed + failed} tests failed` : `${plural(passed, "test", "tests")} passed`);
}

export async function reviewProgram(context: RunContext): Promise<void> {
  const { state } = context;
  context.step("review", "running", "Checking for security problems");
  const programCode = formatSources(readProgramSources(context.root, state.programName));
  try {
    if (isDemo(context.client)) throw new DomainRefusalError("The demo has no AI, so it cannot review code.");
    state.review = await reviewStage({ client: context.client, programCode, programName: state.programName, signal: context.signal });
  } catch (err: unknown) {
    // Deploying your own program must not need an AI key. The missing review is shown and must be accepted.
    const noAi = isDemo(context.client) || (context.intent === "deploy" && err instanceof AuthError);
    if (!noAi) throw err;
    state.review = staticReview(programCode);
    state.reviewMissing = true;
  }
  const { findings, summary } = state.review;
  context.host.emit({ type: "findings", summary, findings });
  const high = findings.filter((f) => f.severity === "high").length;
  const nothing = state.reviewMissing ? "No AI review. The built-in checks found nothing" : "No problems found";
  context.step("review", high > 0 ? "failed" : "done", findings.length === 0 ? nothing : `${plural(findings.length, "finding", "findings")}, ${high} serious`);
}
