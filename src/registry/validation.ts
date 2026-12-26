/**
 * What the on-chain registry accepts (programs/registry/src/lib.rs). Checked here first, so a wrong
 * value costs no transaction.
 * Boundary constraint: Zero vscode imports allowed.
 */

import { z } from "zod";
import { descriptionSchema, pubkeySchema, REGISTRY_LIMITS } from "../core/validation";

export const registrationSchema = z
  .object({
    programId: pubkeySchema,
    name: z.string().max(REGISTRY_LIMITS.nameBytes).regex(/^[a-z][a-z0-9_]*$/, "The name must be snake_case"),
    description: descriptionSchema,
    instructionCount: z.number().int().min(1).max(REGISTRY_LIMITS.instructions),
    generatorVersion: z.string().min(1).max(REGISTRY_LIMITS.versionBytes).regex(/^[\x20-\x7e]+$/),
  })
  .strict();

export type Registration = z.infer<typeof registrationSchema>;
