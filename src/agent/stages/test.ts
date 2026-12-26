/**
 * TEST: asks for TypeScript tests for the program as it is on disk. Writes nothing.
 * Boundary constraint: Zero vscode imports allowed.
 */

import { z } from "zod";
import { generateStructured } from "../../ai/structured";
import type { LlmClient } from "../../ai/types";
import { ANCHOR_TS_PACKAGE } from "../../core/toolchain";
import { assertModelFiles } from "../../project/modelFiles";
import { SkillLoader } from "../skills/loader";
import { GeneratedFileSchema } from "./generate";

export const InstructionCoverageSchema = z.object({
  instructionName: z.string().min(1, "Instruction name cannot be empty").max(64),
  hasHappyPath: z.boolean(),
  hasFailurePath: z.boolean(),
});

export const TestOutputSchema = z.object({
  testFiles: z.array(GeneratedFileSchema).min(1, "Must generate at least one test file").max(10, "Too many test files"),
  coverage: z.array(InstructionCoverageSchema).min(1, "Must cover at least one instruction"),
  needsHumanReview: z.boolean(),
  uncertainty: z.string().max(1000).optional(),
});

export type InstructionCoverage = z.infer<typeof InstructionCoverageSchema>;
export type TestOutput = z.infer<typeof TestOutputSchema>;

export interface TestStageInput {
  client: LlmClient;
  workspaceRoot: string;
  programName: string;
  programCode: string;
  /** The interface the build produced: exact account and argument names. */
  idl?: string;
  skillLoader?: SkillLoader;
  signal?: AbortSignal;
}

function buildPrompt(input: TestStageInput): string {
  const name = input.programName;
  return `Write complete Anchor TypeScript integration tests with Mocha and Chai for this program.
PROGRAM NAME: ${name}

SOURCE CODE:
${input.programCode}
${input.idl ? `\nIDL (target/idl/${name}.json):\n${input.idl}\n` : ""}
Respond with a JSON object adhering to this schema:
{
  "testFiles": [{ "path": "tests/${name}.ts", "content": "import * as anchor from '${ANCHOR_TS_PACKAGE}';\\nimport { expect } from 'chai';\\n..." }],
  "coverage": [{ "instructionName": "instruction_name", "hasHappyPath": true, "hasFailurePath": true }],
  "needsHumanReview": false
}

Rules:
1. Every instruction needs a happy path test and at least one failure path test, such as a wrong signer or an overflow.
2. Test files go in tests/. They run with ts-mocha against a fresh local validator where the program is already deployed.
3. Get the provider from anchor.AnchorProvider.env() and the program from new anchor.Program(idl, provider), with the idl read from ../target/idl/${name}.json. The provider's wallet has test SOL.
4. Use only ${ANCHOR_TS_PACKAGE}, chai and Node's own modules. No placeholder code and no skipped tests.`;
}

export async function testStage(input: TestStageInput): Promise<TestOutput> {
  const { fullPrompt } = (input.skillLoader ?? new SkillLoader()).buildProgressivePrompt({
    userPrompt: `Generate comprehensive tests for ${input.programName}`,
    stage: "TEST",
  });
  const { data } = await generateStructured(
    input.client,
    TestOutputSchema,
    { purpose: "tests", messages: [{ role: "user", content: buildPrompt(input) }], system: fullPrompt, signal: input.signal },
    { maxRepairs: 1 },
  );
  assertModelFiles(input.workspaceRoot, "tests", input.programName, data.testFiles);

  const missing = data.coverage.filter((c) => !c.hasFailurePath).map((c) => c.instructionName);
  if (missing.length > 0) {
    data.needsHumanReview = true;
    data.uncertainty = `Missing failure path test coverage for: ${missing.join(", ")}`;
  }
  return data;
}
