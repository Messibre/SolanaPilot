/**
 * FIX: asks for small search-and-replace patches for the compiler errors. It returns the resulting
 * file changes and writes nothing, so the user sees them first.
 * Boundary constraint: Zero vscode imports allowed.
 */

import { z } from "zod";
import { generateStructured } from "../../ai/structured";
import type { LlmClient } from "../../ai/types";
import { ToolRefusedError } from "../../core/errors";
import { ANCHOR_TOOLCHAIN_RULES, ANCHOR_VERSION } from "../../core/toolchain";
import { relativeWorkspacePathSchema } from "../../core/validation";
import { assertModelFiles } from "../../project/modelFiles";
import { formatSources, readProgramSources, toChanges, type FileChange } from "../../project/project";
import { readWorkspaceFile, type FileToWrite } from "../../security/safeWrite";
import { SkillLoader } from "../skills/loader";
import type { ParsedCompilerError } from "./build";

const MAX_ERROR_CHARS = 6000;

export const PatchItemSchema = z.object({
  file: relativeWorkspacePathSchema,
  search: z.string().min(1, "Search pattern cannot be empty").max(10_000),
  replace: z.string().max(10_000),
  explanation: z.string().max(500).optional(),
});

export const FixOutputSchema = z.object({
  patches: z.array(PatchItemSchema).min(1, "Must provide at least one patch").max(10),
  strategy: z.string().min(1).max(1000).optional(),
  needsHumanReview: z.boolean(),
  uncertainty: z.string().max(1000).optional(),
});

export type PatchItem = z.infer<typeof PatchItemSchema>;
export type FixOutput = z.infer<typeof FixOutputSchema>;

/** Replaces the one place where the search text appears. Zero or several places is an error. */
export function applyPatchToText(content: string, patch: PatchItem): string {
  const useCrlf = !content.includes(patch.search) && content.includes("\r\n");
  const adapt = (text: string): string => (useCrlf ? text.replace(/\r?\n/g, "\r\n") : text);
  const search = adapt(patch.search);
  const first = content.indexOf(search);
  if (first === -1) throw new ToolRefusedError(`Patch failed: search pattern not found in ${patch.file}`);
  if (content.indexOf(search, first + 1) !== -1) {
    throw new ToolRefusedError(`Patch failed: the search text appears more than once in ${patch.file}. Include more lines around it.`);
  }
  return content.slice(0, first) + adapt(patch.replace) + content.slice(first + search.length);
}

/** Works out the result of all patches together. Throws when any of them does not fit; writes nothing. */
export function applyPatches(root: string, programName: string, patches: readonly PatchItem[]): FileChange[] {
  const texts = new Map<string, string>();
  for (const patch of patches) {
    assertModelFiles(root, "program", programName, [{ path: patch.file, content: patch.replace }]);
    const current = texts.get(patch.file) ?? readWorkspaceFile(root, patch.file);
    if (current === undefined) throw new ToolRefusedError(`Patch failed: ${patch.file} does not exist`);
    texts.set(patch.file, applyPatchToText(current, patch));
  }
  const files: FileToWrite[] = [...texts].map(([path, content]) => ({ path, content }));
  return toChanges(root, files);
}

export interface FixStageInput {
  client: LlmClient;
  workspaceRoot: string;
  programName: string;
  errors: readonly ParsedCompilerError[];
  round: number;
  maxRounds: number;
  /** true when the last fix left the same error. */
  isRepeated: boolean;
  skillLoader?: SkillLoader;
  signal?: AbortSignal;
}

function buildPrompt(input: FixStageInput): string {
  const strategy = input.isRepeated
    ? "ALTERNATIVE STRATEGY REQUIRED: the last patch left the same error. Look again at the account structs, seeds, lifetimes and Anchor constraints instead of repeating a small edit."
    : "Provide small, targeted patches that resolve the compiler errors.";
  return `The Anchor build failed.
PROGRAM: ${input.programName}
ROUND: ${input.round} of ${input.maxRounds}
STRATEGY DIRECTIVE: ${strategy}

COMPILER OUTPUT:
${input.errors.map((e) => e.raw).join("\n\n").slice(0, MAX_ERROR_CHARS)}

CURRENT SOURCE:
${formatSources(readProgramSources(input.workspaceRoot, input.programName))}

Respond with a JSON patch object:
{
  "patches": [
    {
      "file": "programs/${input.programName}/src/lib.rs",
      "search": "exact text from the current source",
      "replace": "new text",
      "explanation": "why this fixes the error"
    }
  ],
  "strategy": "what you changed and why",
  "needsHumanReview": false
}

Rules:
1. "search" must match the current source exactly and appear only once in the file. Include enough lines.
2. Only change .rs files in programs/${input.programName}/src. Do not rewrite whole files.
3. Use correct Anchor ${ANCHOR_VERSION} idioms.

${ANCHOR_TOOLCHAIN_RULES}`;
}

/** Asks for patches and applies them in memory. A patch that does not fit goes back to the model once. */
export async function fixStage(input: FixStageInput): Promise<FileChange[]> {
  const { fullPrompt } = (input.skillLoader ?? new SkillLoader()).buildProgressivePrompt({
    userPrompt: `Fix compiler error for ${input.programName}: ${input.errors[0]?.message ?? ""}`,
    stage: "FIX",
  });
  const messages = [{ role: "user" as const, content: buildPrompt(input) }];
  const ask = () =>
    generateStructured(
      input.client,
      FixOutputSchema,
      { purpose: "fix", messages: [...messages], system: fullPrompt, signal: input.signal },
      { maxRepairs: 1 },
    );

  const first = await ask();
  try {
    return applyPatches(input.workspaceRoot, input.programName, first.data.patches);
  } catch (err: unknown) {
    if (!(err instanceof ToolRefusedError)) throw err;
    messages.push(
      { role: "user", content: `Your last patch could not be used. ${err.userMessage}\nYour patch was:\n${first.raw}\nSend a corrected JSON patch object.` },
    );
  }
  const second = await ask();
  return applyPatches(input.workspaceRoot, input.programName, second.data.patches);
}
