/**
 * Normalized types for the AI providers.
 * Zero vscode imports allowed.
 */

import type { ProviderId } from "../core/validation";

export type MessageRole = "system" | "user" | "assistant";

export interface LlmMessage {
  role: MessageRole;
  content: string;
}

/** What the answer is for. The demo provider picks its fixed example by it; logs show it. */
export type LlmPurpose = "chat" | "plan" | "generate" | "fix" | "tests" | "review" | "frontend";

export interface LlmRequest {
  purpose?: LlmPurpose;
  messages: LlmMessage[];
  system?: string;
  jsonMode?: boolean;
  /** Sent only to providers whose current models accept it. */
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface LlmUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface LlmResult {
  text: string;
  provider: ProviderId;
  model: string;
  usage?: LlmUsage;
  latencyMs?: number;
}

export interface LlmClient {
  readonly id: ProviderId;
  generate(req: LlmRequest): Promise<LlmResult>;
  /** Checks the key, the address and the model name without generating text. Throws a typed error. */
  healthCheck(signal?: AbortSignal): Promise<void>;
}
