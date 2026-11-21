import { z } from "zod";
import type { WorkspaceFile } from "../fileWriter";

export const MAX_MESSAGE_TEXT_LENGTH = 100_000;

export const ChatModeSchema = z.enum(["ask", "agent"]);

export const AskMessageSchema = z
  .object({
    type: z.literal("ask"),
    text: z.string().max(MAX_MESSAGE_TEXT_LENGTH),
    mode: ChatModeSchema,
  })
  .strict();

export const RerunMessageSchema = z
  .object({
    type: z.literal("rerun"),
    text: z.string().max(MAX_MESSAGE_TEXT_LENGTH),
    mode: ChatModeSchema,
  })
  .strict();

export const ShowDraftMessageSchema = z
  .object({
    type: z.literal("showDraft"),
    text: z.string().max(MAX_MESSAGE_TEXT_LENGTH),
  })
  .strict();

export const InsertCodeMessageSchema = z
  .object({
    type: z.literal("insertCode"),
    code: z.string().max(MAX_MESSAGE_TEXT_LENGTH),
  })
  .strict();

export const WorkspacePreviewChoiceMessageSchema = z
  .object({
    type: z.literal("workspacePreviewChoice"),
    previewId: z.string().min(1).max(256),
    choice: z.enum(["write", "cancel"]),
  })
  .strict();

export const WorkspacePreviewDiffMessageSchema = z
  .object({
    type: z.literal("workspacePreviewDiff"),
    previewId: z.string().min(1).max(256),
  })
  .strict();

export const ClearHistoryMessageSchema = z
  .object({
    type: z.literal("clearHistory"),
  })
  .strict();

/** Webview finished loading and wants the current provider/model (handshake). */
export const ReadyMessageSchema = z.object({ type: z.literal("ready") }).strict();

/** Provider ids accepted by the `solanaPilot.provider` setting. */
export const ProviderIdSchema = z.enum(["gemini", "anthropic", "openaiCompatible", "ollama", "mock"]);

export const SetProviderMessageSchema = z
  .object({
    type: z.literal("setProvider"),
    provider: ProviderIdSchema,
    model: z.string().min(1).max(200),
  })
  .strict();

/** User pressed "Cancel run" while a run was in flight. */
export const CancelRunMessageSchema = z.object({ type: z.literal("cancelRun") }).strict();

export const IncomingWebviewMessageSchema = z.discriminatedUnion("type", [
  ReadyMessageSchema,
  SetProviderMessageSchema,
  CancelRunMessageSchema,
  AskMessageSchema,
  RerunMessageSchema,
  ShowDraftMessageSchema,
  InsertCodeMessageSchema,
  WorkspacePreviewChoiceMessageSchema,
  WorkspacePreviewDiffMessageSchema,
  ClearHistoryMessageSchema,
]);

export type IncomingWebviewMessage = z.infer<
  typeof IncomingWebviewMessageSchema
>;

export function parseIncomingWebviewMessage(
  data: unknown,
): IncomingWebviewMessage {
  return IncomingWebviewMessageSchema.parse(data);
}

export function safeParseIncomingWebviewMessage(data: unknown) {
  return IncomingWebviewMessageSchema.safeParse(data);
}

export type ProviderId = z.infer<typeof ProviderIdSchema>;

/** Stages the webview can display (subset of the agent PipelineMachine stages). */
export type DisplayStage = "PLAN" | "GENERATE" | "BUILD" | "FIX" | "TEST" | "REVIEW" | "DEPLOY" | "REGISTER";
export type StageStatus = "running" | "completed" | "failed";
export type RunOutcome = "done" | "cancelled" | "failed" | "budget_exhausted";

/**
 * Messages the extension sends to the webview. The webview validates every field itself and ignores
 * unknown types (it must survive a malformed or hostile message).
 *
 * Pipeline events (pipelineStage, budget, buildLog, reviewFindings, receipt) are rendered by the
 * webview, but the chat's Agent mode does not run the staged PipelineMachine yet, so the extension
 * does not emit them today; the pipeline panel stays hidden until one arrives (see taskslist P-001).
 */
export interface WebviewOutgoingMessage {
  type:
    | "thinking"
    | "response"
    | "error"
    | "insertCode"
    | "modeSuggestion"
    | "workspacePreview"
    | "settings"
    | "runEnded"
    | "pipelineStage"
    | "budget"
    | "buildLog"
    | "reviewFindings"
    | "receipt";
  text?: string;
  /** Extra technical detail for an error, shown behind a "Details" disclosure. */
  detail?: string;
  originalPrompt?: string;
  mode?: "ask" | "agent";
  previewId?: string;
  files?: WorkspaceFile[];
  provider?: ProviderId;
  model?: string;
  outcome?: RunOutcome;
  stage?: DisplayStage;
  status?: StageStatus;
  usedSteps?: number;
  maxSteps?: number;
  findings?: Array<{ severity: "low" | "medium" | "high"; title: string }>;
  items?: Array<{ label: string; value: string }>;
}

