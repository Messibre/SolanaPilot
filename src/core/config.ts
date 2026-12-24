/**
 * Typed configuration schema and loader using Zod.
 * Adheres strictly to Agent.md §8 and §10.
 * Zero vscode imports allowed.
 */

import { z } from "zod";
import { ConfigError } from "./errors";
import {
  providerIdSchema,
  modelNameSchema,
} from "./validation";

export const timeoutsSchema = z
  .strictObject({
    requestMs: z.number().int().min(1000).max(300000).default(300000),
    /** A model on the user's own computer can be much slower than a hosted one. */
    ollamaMs: z.number().int().min(1000).max(3600000).default(900000),
  })
  .prefault({});

export const retriesSchema = z
  .strictObject({
    maxRetries: z.number().int().min(0).max(5).default(2),
  })
  .prefault({});

export const budgetsSchema = z
  .strictObject({
    maxSteps: z.number().int().min(1).max(100).default(25),
    maxTokens: z.number().int().min(1000).max(10000000).default(500000),
    /** Time spent waiting for the model. Builds and the user's reading time do not count. */
    maxWallClockSec: z.number().int().min(10).max(7200).default(1800),
  })
  .prefault({});

export const ollamaSchema = z
  .strictObject({
    baseUrl: z.string().trim().min(1).max(2048).default("http://127.0.0.1:11434"),
  })
  .prefault({});

export const customEndpointSchema = z
  .strictObject({
    baseUrl: z.string().trim().max(2048).default(""),
    isLocal: z.boolean().default(false),
  })
  .prefault({});

export const configSchema = z.strictObject({
  provider: providerIdSchema.default("gemini"),
  /** Empty = the provider's default model from ai/models.ts. */
  model: z.union([z.literal(""), modelNameSchema]).default(""),
  /**
   * Providers to try when the chosen one fails. Empty by default: a fallback sends the user's code
   * to another company, so it happens only when the user names that company here.
   */
  fallbackOrder: z.array(providerIdSchema).max(6).default([]),
  timeouts: timeoutsSchema,
  retries: retriesSchema,
  budgets: budgetsSchema,
  ollama: ollamaSchema,
  customEndpoint: customEndpointSchema,
  maxHistoryMessages: z.number().int().min(1).max(100).default(10),
});

export type TimeoutsConfig = z.infer<typeof timeoutsSchema>;
export type RetriesConfig = z.infer<typeof retriesSchema>;
export type BudgetsConfig = z.infer<typeof budgetsSchema>;
export type OllamaConfig = z.infer<typeof ollamaSchema>;
export type CustomEndpointConfig = z.infer<typeof customEndpointSchema>;
export type SolanaPilotConfig = z.infer<typeof configSchema>;

/**
 * Pure configuration loader.
 * Returns a validated SolanaPilotConfig with defaults applied,
 * or throws a typed ConfigError naming the invalid key.
 */
export function loadConfig(raw: unknown = {}): SolanaPilotConfig {
  const input = raw === undefined || raw === null ? {} : raw;
  const result = configSchema.safeParse(input);

  if (!result.success) {
    const firstIssue = result.error.issues[0];
    const pathStr =
      firstIssue && firstIssue.path.length > 0 ? firstIssue.path.join(".") : "config";
    const msg = firstIssue ? firstIssue.message : "Invalid configuration";
    throw new ConfigError(`Invalid configuration for '${pathStr}': ${msg}`, result.error);
  }

  return result.data;
}
