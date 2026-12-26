/**
 * Run the tests and the security review. Both use the files on disk.
 * Boundary constraint: Zero vscode imports allowed.
 */

import { AuthError } from "../core/errors";
import { formatSources, prepareTestFiles, readProgramSources } from "../project/project";
import { readWorkspaceFile } from "../security/safeWrite";
import { plural, type RunContext } from "./runContext";
import { reviewStage, staticReview } from "./stages/review";
import { testStage } from "./stages/test";
import { writeFiles } from "./writeFlow";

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
  context.step("tests", "running", "Running the tests on a local network");
  state.tests = await services.runTests({
    root,
    programName: state.programName,
    programId: state.programId,
    testPaths: output.testFiles.map((file) => file.path),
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
    state.review = await reviewStage({ client: context.client, programCode, programName: state.programName, signal: context.signal });
  } catch (err: unknown) {
    // Deploying your own program must not need an AI key. The missing review is shown and must be accepted.
    if (!(context.intent === "deploy" && err instanceof AuthError)) throw err;
    state.review = staticReview(programCode);
    state.reviewMissing = true;
  }
  const { findings, summary } = state.review;
  context.host.emit({ type: "findings", summary, findings });
  const high = findings.filter((f) => f.severity === "high").length;
  context.step("review", high > 0 ? "failed" : "done", findings.length === 0 ? "No problems found" : `${plural(findings.length, "finding", "findings")}, ${high} serious`);
}
