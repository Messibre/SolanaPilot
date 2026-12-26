/**
 * Messages between the extension and the panel's web page. The page is treated as untrusted: every
 * message from it is checked here. The page checks what it receives as well.
 */

import { z } from "zod";
import type { ApprovalKind, RunStep, StepStatus, TestResult } from "../agent/host";
import type { RunOutcome } from "../agent/runContext";
import type { PlanOutput } from "../agent/stages/plan";
import type { ReviewFinding } from "../agent/stages/review";
import { providerIdSchema, type ProviderId } from "../core/validation";
import type { ToolCheck } from "../exec/toolCheck";

export const MAX_MESSAGE_TEXT_LENGTH = 100_000;

export const ChatModeSchema = z.enum(["ask", "agent"]);
export type ChatMode = z.infer<typeof ChatModeSchema>;

const text = z.string().max(MAX_MESSAGE_TEXT_LENGTH);
const id = z.string().min(1).max(100);

/** Buttons in the panel that start something outside of it. */
export const PanelActionSchema = z.enum([
  "setKey", "testConnection", "checkTools", "installHelp", "openFolder", "openSettings",
  "showLogs", "exportReceipt", "deploy", "register", "frontend", "startApp", "openExplorer", "getSol",
]);
export type PanelAction = z.infer<typeof PanelActionSchema>;

export const IncomingWebviewMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ready") }).strict(),
  z.object({ type: z.literal("ask"), text, mode: ChatModeSchema }).strict(),
  z.object({ type: z.literal("cancelRun") }).strict(),
  z.object({ type: z.literal("clearHistory") }).strict(),
  z.object({ type: z.literal("insertCode"), code: text }).strict(),
  z.object({ type: z.literal("setProvider"), provider: providerIdSchema, model: z.string().max(200) }).strict(),
  z.object({ type: z.literal("approval"), id, approved: z.boolean() }).strict(),
  z.object({ type: z.literal("viewDiff"), id, path: z.string().min(1).max(1024) }).strict(),
  z.object({ type: z.literal("action"), action: PanelActionSchema }).strict(),
]);

export type IncomingWebviewMessage = z.infer<typeof IncomingWebviewMessageSchema>;

export function parseIncomingWebviewMessage(data: unknown): IncomingWebviewMessage {
  return IncomingWebviewMessageSchema.parse(data);
}

export function safeParseIncomingWebviewMessage(data: unknown) {
  return IncomingWebviewMessageSchema.safeParse(data);
}

export interface PanelSettings {
  type: "settings";
  provider: ProviderId;
  model: string;
  providers: Array<{ id: ProviderId; label: string; needsKey: boolean; keyUrl?: string; models: readonly string[] }>;
  /** false until the user has picked a provider themselves. */
  providerChosen: boolean;
  key: "saved" | "missing" | "not needed";
  /** undefined = not checked yet. */
  tools?: ToolCheck[];
  hasFolder: boolean;
  running: boolean;
}

export interface ActionButton {
  action: PanelAction;
  label: string;
}

export interface LabelValue {
  label: string;
  value: string;
}

/** A question to the user. Nothing happens until the answer. */
export interface ApprovalView {
  type: "approval";
  id: string;
  kind: ApprovalKind;
  title: string;
  text: string;
  warning?: string;
  files: Array<{ path: string; isNew: boolean; added: number; removed: number; warning?: string }>;
  details: LabelValue[];
  problems: string[];
  approve: string;
  decline: string;
}

export type WebviewOutgoingMessage =
  | PanelSettings
  /** A run started from a command: shown as if the user had typed it. */
  | { type: "userMessage"; text: string; mode: ChatMode }
  | { type: "runStarted"; mode: ChatMode }
  | { type: "response"; text: string }
  | { type: "notice"; text: string; actions?: ActionButton[] }
  | { type: "error"; text: string; detail?: string; actions: ActionButton[] }
  | { type: "step"; step: RunStep; status: StepStatus; text: string }
  | { type: "plan"; plan: PlanOutput }
  | ApprovalView
  | { type: "approvalClosed"; id: string; approved: boolean }
  | { type: "log"; step: RunStep; text: string }
  | { type: "tests"; tests: TestResult[] }
  | { type: "findings"; summary: string; findings: ReviewFinding[] }
  | { type: "result"; text: string; items: LabelValue[]; actions: ActionButton[] }
  | { type: "insertCode" }
  | { type: "runEnded"; outcome: RunOutcome };
