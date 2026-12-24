/**
 * PLAN: turns the user's idea into a short structured plan.
 * Boundary constraint: Zero vscode imports allowed.
 */

import { z } from "zod";
import { generateStructured } from "../../ai/structured";
import type { LlmClient } from "../../ai/types";
import { descriptionSchema, programNameSchema } from "../../core/validation";
import { SkillLoader } from "../skills/loader";

export const PlanAccountSchema = z.object({
  name: z.string().min(1, "Account name cannot be empty").max(64, "Account name exceeds 64 chars"),
  description: z.string().max(500, "Account description exceeds 500 chars").optional(),
  isMut: z.boolean().optional(),
  isSigner: z.boolean().optional(),
  seeds: z.array(z.string().max(64)).optional(),
});

export const PlanInstructionSchema = z.object({
  name: z.string().min(1, "Instruction name cannot be empty").max(64, "Instruction name exceeds 64 chars"),
  description: z.string().max(500, "Instruction description exceeds 500 chars").optional(),
  accounts: z.array(z.string().max(64)).optional(),
  args: z.array(z.object({ name: z.string().min(1).max(64), type: z.string().min(1).max(64) })).optional(),
});

export const PlanOutputSchema = z.object({
  programName: programNameSchema,
  description: descriptionSchema,
  accounts: z
    .array(z.union([z.string().min(1).max(100), PlanAccountSchema]))
    .min(1, "Plan must define at least one account")
    .max(50, "Too many accounts"),
  instructions: z
    .array(z.union([z.string().min(1).max(100), PlanInstructionSchema]))
    .min(1, "Plan must define at least one instruction")
    .max(50, "Too many instructions"),
  risks: z.array(z.string().min(1).max(1000)),
  needsHumanReview: z.boolean(),
  uncertainty: z.string().max(1000).optional(),
});

export type PlanAccount = z.infer<typeof PlanAccountSchema>;
export type PlanInstruction = z.infer<typeof PlanInstructionSchema>;
export type PlanOutput = z.infer<typeof PlanOutputSchema>;

export interface PlanStageInput {
  client: LlmClient;
  userPrompt: string;
  /** Set when the user changes an existing program. */
  existing?: { programName: string; sources: string };
  /** Names of the programs in the folder, which a new program cannot use. */
  taken?: readonly string[];
  skillLoader?: SkillLoader;
  maxRepairs?: number;
  signal?: AbortSignal;
}

function existingSection(existing: PlanStageInput["existing"]): string {
  if (!existing) return "";
  return `
This changes the EXISTING program "${existing.programName}". Keep its name, its accounts and its other instructions.
CURRENT SOURCE:
${existing.sources}
`;
}

function takenNames({ existing, taken = [] }: PlanStageInput): string {
  return existing || taken.length === 0 ? "" : ` These names are taken, choose another one: ${taken.join(", ")}.`;
}

export async function planStage(input: PlanStageInput): Promise<PlanOutput> {
  const { fullPrompt } = (input.skillLoader ?? new SkillLoader()).buildProgressivePrompt({
    userPrompt: input.userPrompt,
    stage: "PLAN",
  });
  const content = `Plan the following Solana program with Anchor.
REQUEST: ${input.userPrompt}
${existingSection(input.existing)}
Respond with a JSON object that adheres strictly to this schema:
{
  "programName": "${input.existing?.programName ?? "snake_case_name"}",
  "description": "one short sentence for people who do not know Solana",
  "accounts": [{ "name": "AccountName", "description": "purpose", "isMut": true, "isSigner": false }],
  "instructions": [{ "name": "instruction_name", "description": "purpose" }],
  "risks": ["a security or design risk"],
  "needsHumanReview": false,
  "uncertainty": "optional: what was unclear in the request"
}

Constraints:
1. programName: snake_case, starts with a letter, 3 to 50 characters.${takenNames(input)}
2. description: at most 200 bytes. It is stored on-chain.
3. If something is ambiguous, risky or holds other people's money without clear rules, set needsHumanReview to true and say why in "uncertainty".`;

  const result = await generateStructured(
    input.client,
    PlanOutputSchema,
    { purpose: "plan", messages: [{ role: "user", content }], system: fullPrompt, signal: input.signal },
    { maxRepairs: input.maxRepairs ?? 1 },
  );
  return result.data;
}
