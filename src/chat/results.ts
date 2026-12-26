/** What the panel shows at the end of a run, and which button helps after an error. */

import type { RunSummary } from "../agent/runContext";
import { MissingKeyError } from "../ai/createClient";
import { AuthError, classify, ConfigError, type SolanaPilotError } from "../core/errors";
import { ToolNotFoundError } from "../exec/resolveExecutable";
import { redactString } from "../security/redact";
import type { ActionButton, LabelValue, WebviewOutgoingMessage } from "./protocol";

export function actionsForError(error: SolanaPilotError): ActionButton[] {
  if (error instanceof MissingKeyError) return [{ action: "setKey", label: "Add a key" }];
  if (error instanceof AuthError) return [{ action: "setKey", label: "Change the key" }, { action: "testConnection", label: "Test the connection" }];
  if (error instanceof ToolNotFoundError) return [{ action: "installHelp", label: "How to install" }, { action: "checkTools", label: "Check again" }];
  if (/test SOL|faucet/i.test(error.userMessage)) return [{ action: "getSol", label: "Get test SOL" }, { action: "deploy", label: "Deploy again" }];
  if (error instanceof ConfigError && /setting|solanaPilot\./.test(error.userMessage)) return [{ action: "openSettings", label: "Open settings" }];
  return [{ action: "showLogs", label: "Show the log" }];
}

export function errorMessage(err: unknown): Extract<WebviewOutgoingMessage, { type: "error" }> {
  const error = classify(err);
  const cause = error.cause instanceof Error && error.category !== "schema_violation" ? redactString(error.cause.message).slice(0, 2000) : undefined;
  return { type: "error", text: redactString(error.userMessage), detail: cause, actions: actionsForError(error) };
}

function duration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

export function resultItems(summary: RunSummary): LabelValue[] {
  const items: LabelValue[] = [];
  const add = (label: string, value: string | undefined): void => {
    if (value) items.push({ label, value });
  };
  add("Program", summary.programName);
  add("Address", summary.deployed ? summary.programId : undefined);
  add("Network", summary.deployed?.cluster);
  add("Deploy transaction", summary.deployed?.signature);
  add("Registry transaction", summary.registered?.signature);
  add("Registry entry", summary.registered?.entryAddress);
  add("Files written", summary.filesWritten.length > 0 ? String(summary.filesWritten.length) : undefined);
  add("Fixes", summary.fixRounds > 0 ? String(summary.fixRounds) : undefined);
  add("Tests", summary.tests ? `${summary.tests.passed} passed, ${summary.tests.failed} failed` : undefined);
  add("AI tokens", summary.usage.tokens > 0 ? summary.usage.tokens.toLocaleString("en-US") : undefined);
  add("Time", duration(summary.durationMs));
  return items;
}

export function resultActions(summary: RunSummary): ActionButton[] {
  const actions: ActionButton[] = [];
  if (summary.deployed?.cluster === "devnet") actions.push({ action: "openExplorer", label: "See it on-chain" });
  if (summary.deployed && !summary.registered) actions.push({ action: "register", label: "Add to the registry" });
  if (summary.outcome === "done" && !summary.deployed) actions.push({ action: "deploy", label: "Deploy" });
  if (summary.outcome === "done" && summary.programName) actions.push({ action: "frontend", label: "Create a web app" });
  actions.push({ action: "exportReceipt", label: "Save a report" });
  return actions;
}
