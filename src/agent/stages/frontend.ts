/**
 * FRONTEND: asks for the React part of a web app for a built program. Writes nothing.
 * Boundary constraint: Zero vscode imports allowed.
 */

import { z } from "zod";
import { generateStructured } from "../../ai/structured";
import type { LlmClient } from "../../ai/types";
import { ConfigError, SchemaViolationError } from "../../core/errors";
import type { Cluster } from "../../deploy/types";
import { FRONTEND_FIXED_FILES, frontendFixedFiles } from "../../project/frontendTemplates";
import { assertModelFiles } from "../../project/modelFiles";
import { toChanges, type FileChange } from "../../project/project";
import { readWorkspaceFile } from "../../security/safeWrite";
import { FRONTEND_PROMPT } from "../skills/frontendWallet";
import { SkillLoader } from "../skills/loader";
import { GeneratedFileSchema, MAX_FILES_COUNT } from "./generate";

export const FrontendGenerationSchema = z.object({
  files: z.array(GeneratedFileSchema).min(1, "At least one frontend file required").max(MAX_FILES_COUNT),
  needsHumanReview: z.boolean(),
  uncertainty: z.string().max(1000).optional(),
});

export type FrontendGenerationResponse = z.infer<typeof FrontendGenerationSchema>;

export interface FrontendStageInput {
  client: LlmClient;
  workspaceRoot: string;
  programName: string;
  cluster: Cluster;
  userPrompt: string;
  signal?: AbortSignal;
}

export function buildFrontendPrompt(programName: string, idl: string, userPrompt: string): string {
  return `${FRONTEND_PROMPT}
PROGRAM: ${programName}
WISHES: ${userPrompt}

IDL (already saved as app/src/idl.json):
${idl}

Respond with a JSON object adhering to this schema:
{
  "files": [{ "path": "app/src/App.tsx", "content": "complete file" }],
  "needsHumanReview": false
}`;
}

/** The complete set of file changes for the web app: the fixed files plus what the AI wrote. */
export async function frontendStage(input: FrontendStageInput): Promise<FileChange[]> {
  const { workspaceRoot: root, programName } = input;
  const idl = readWorkspaceFile(root, `target/idl/${programName}.json`);
  if (!idl) throw new ConfigError(`${programName} is not built yet. Build it first, then create the web app.`);

  const { fullPrompt } = new SkillLoader().buildProgressivePrompt({ userPrompt: "frontend wallet", stage: "FRONTEND" });
  const { data } = await generateStructured(
    input.client,
    FrontendGenerationSchema,
    {
      purpose: "frontend",
      messages: [{ role: "user", content: buildFrontendPrompt(programName, idl, input.userPrompt) }],
      system: fullPrompt,
      signal: input.signal,
    },
    { maxRepairs: 1 },
  );

  const fixed = new Set(FRONTEND_FIXED_FILES.map((file) => `app/${file}`.toLowerCase()));
  const files = data.files.filter((file) => !fixed.has(file.path.toLowerCase()));
  assertModelFiles(root, "frontend", programName, files);
  if (!files.some((file) => file.path === "app/src/App.tsx")) throw new SchemaViolationError("The AI did not send app/src/App.tsx.");

  return toChanges(root, [...frontendFixedFiles(idl, input.cluster), ...files]).map((change) =>
    change.path === "app/package.json" ? { ...change, warning: "Lists the npm packages the web app downloads." } : change,
  );
}
