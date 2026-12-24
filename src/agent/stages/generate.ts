/**
 * GENERATE: asks for the program's Rust sources. Project files such as Cargo.toml come from
 * project/templates.ts, never from the model.
 * Boundary constraint: Zero vscode imports allowed.
 */

import { z } from "zod";
import { generateStructured } from "../../ai/structured";
import type { LlmClient } from "../../ai/types";
import { SchemaViolationError } from "../../core/errors";
import { ANCHOR_TOOLCHAIN_RULES, ANCHOR_VERSION } from "../../core/toolchain";
import { programNameSchema, relativeWorkspacePathSchema } from "../../core/validation";
import { assertModelFiles } from "../../project/modelFiles";
import { SkillLoader } from "../skills/loader";
import type { PlanOutput } from "./plan";

export const MAX_FILE_SIZE_BYTES = 1_000_000;
export const MAX_FILES_COUNT = 50;

export const GeneratedFileSchema = z.object({
  path: relativeWorkspacePathSchema,
  content: z
    .string()
    .min(1, "File content cannot be empty")
    .max(MAX_FILE_SIZE_BYTES, `File content exceeds ${MAX_FILE_SIZE_BYTES} bytes limit`),
});

export const GenerateOutputSchema = z.object({
  programName: programNameSchema,
  files: z
    .array(GeneratedFileSchema)
    .min(1, "At least one file must be generated")
    .max(MAX_FILES_COUNT, `Cannot generate more than ${MAX_FILES_COUNT} files`),
  needsHumanReview: z.boolean(),
  uncertainty: z.string().max(1000).optional(),
});

export type GeneratedFile = z.infer<typeof GeneratedFileSchema>;
export type GenerateOutput = z.infer<typeof GenerateOutputSchema>;

export interface GenerateStageInput {
  client: LlmClient;
  workspaceRoot: string;
  plan: PlanOutput;
  /** Current sources, when the user changes an existing program. */
  existingSources?: string;
  userPrompt?: string;
  skillLoader?: SkillLoader;
  maxRepairs?: number;
  signal?: AbortSignal;
}

function buildPrompt(input: GenerateStageInput): string {
  const { plan } = input;
  const existing = input.existingSources
    ? `\nThis changes an existing program. REQUEST: ${input.userPrompt ?? plan.description}\nReturn every file you change in full and keep what the request does not touch.\nCURRENT SOURCE:\n${input.existingSources}\n`
    : "";
  return `Write the Rust source of this Anchor program:
PROGRAM NAME: ${plan.programName}
DESCRIPTION: ${plan.description}
ACCOUNTS: ${JSON.stringify(plan.accounts, null, 2)}
INSTRUCTIONS: ${JSON.stringify(plan.instructions, null, 2)}
RISKS: ${JSON.stringify(plan.risks, null, 2)}
${existing}
Respond with a JSON object adhering to this schema:
{
  "programName": "${plan.programName}",
  "files": [{ "path": "programs/${plan.programName}/src/lib.rs", "content": "complete Rust source" }],
  "needsHumanReview": false
}

Rules:
1. Only .rs files in programs/${plan.programName}/src. SolanaPilot creates Cargo.toml and Anchor.toml itself.
2. Complete code that compiles. No placeholders.
3. Use Anchor ${ANCHOR_VERSION} idioms, checked arithmetic, and check signers and mutability.
4. The #[program] module is named ${plan.programName}. Write declare_id!("11111111111111111111111111111111"); SolanaPilot puts in the real address.

${ANCHOR_TOOLCHAIN_RULES}`;
}

/** Returns validated sources. Writes nothing. */
export async function generateStage(input: GenerateStageInput): Promise<GenerateOutput> {
  const { fullPrompt } = (input.skillLoader ?? new SkillLoader()).buildProgressivePrompt({
    userPrompt: input.plan.description,
    stage: "GENERATE",
  });
  const { data } = await generateStructured(
    input.client,
    GenerateOutputSchema,
    { purpose: "generate", messages: [{ role: "user", content: buildPrompt(input) }], system: fullPrompt, signal: input.signal },
    { maxRepairs: input.maxRepairs ?? 1 },
  );

  const name = input.plan.programName;
  if (data.programName !== name) {
    throw new SchemaViolationError(`Generated programName '${data.programName}' does not match plan programName '${name}'`);
  }
  assertModelFiles(input.workspaceRoot, "program", name, data.files);
  if (!input.existingSources && !data.files.some((file) => file.path === `programs/${name}/src/lib.rs`)) {
    throw new SchemaViolationError(`The AI did not send programs/${name}/src/lib.rs.`);
  }
  return data;
}
