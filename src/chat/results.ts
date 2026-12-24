/** What the panel shows at the end of a run, and which button helps after an error. */

import { plural, type RunSummary } from "../agent/runContext";
import { MissingKeyError } from "../ai/createClient";
import { AuthError, classify, ConfigError, type SolanaPilotError } from "../core/errors";
import { ToolNotFoundError } from "../exec/resolveExecutable";
import { redactString } from "../security/redact";
import type { ActionButton, LabelValue, WebviewOutgoingMessage } from "./protocol";

type ResultMessage = Extract<WebviewOutgoingMessage, { type: "result" }>;
type ErrorMessage = Extract<WebviewOutgoingMessage, { type: "error" }>;

const TRY_AGAIN: ActionButton = { action: "retry", label: "Try again" };
const SHOW_LOG: ActionButton = { action: "showLogs", label: "Show the log" };

export function actionsForError(error: SolanaPilotError): ActionButton[] {
  const text = error.userMessage;
  if (error instanceof MissingKeyError) return [{ action: "setKey", label: "Add a key" }, TRY_AGAIN];
  if (error instanceof AuthError) return [{ action: "setKey", label: "Change the key" }, { action: "testConnection", label: "Test the connection" }, TRY_AGAIN];
  if (error instanceof ToolNotFoundError) return [{ action: "installHelp", label: "How to install" }, { action: "checkTools", label: "Check again" }];
  if (/^Open a folder/.test(text)) return [{ action: "openFolder", label: "Open a folder" }];
  if (/The demo cannot/.test(text)) return [{ action: "chooseAi", label: "Choose an AI" }, SHOW_LOG];
  if (/solana airdrop/.test(text)) return [{ action: "deploy", label: "Deploy again" }];
  if (/test SOL|faucet/i.test(text)) return [{ action: "getSol", label: "Get test SOL" }, { action: "deploy", label: "Deploy again" }];
  if (/^The program does not build/.test(text)) return [{ action: "fixBuild", label: "Ask the AI to fix it" }, SHOW_LOG];
  if (error instanceof ConfigError && /setting|solanaPilot\./.test(text)) return [{ action: "openSettings", label: "Open settings" }, TRY_AGAIN];
  if (/Deploy it first/.test(text)) return [{ action: "deploy", label: "Deploy it" }];
  return [TRY_AGAIN, SHOW_LOG];
}

/** What is different on disk and on the network. Says so when nobody can know. */
export function whatChanged(summary: RunSummary): string {
  const count = summary.filesWritten.length;
  const disk = count === 0 ? "Your files were not changed." : `${plural(count, "file was", "files were")} written and ${count === 1 ? "stays" : "stay"} in your folder.`;
  if (summary.deployed) return `${disk} The program is on ${summary.deployed.cluster}.`;
  if (summary.deployStarted) return `${disk} The deploy had already started, so a part of it may be on the network.`;
  return `${disk} Nothing was deployed.`;
}

export function errorMessage(err: unknown, summary?: RunSummary): ErrorMessage {
  const error = classify(err);
  const cause = error.cause instanceof Error && error.category !== "schema_violation" ? redactString(error.cause.message).slice(0, 2000) : undefined;
  const actions = actionsForError(error);
  if (!summary) return { type: "error", text: redactString(error.userMessage), detail: cause, actions };
  return {
    type: "error",
    text: redactString(error.userMessage),
    changed: whatChanged(summary),
    detail: cause,
    more: [...facts(summary), ...details(summary)],
    actions: [...actions, { action: "exportReceipt", label: "Save a report" }],
  };
}

function duration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

const NETWORKS: Record<string, string> = { devnet: "Solana devnet, a public test network", localnet: "Local validator on this computer" };

/** The few facts worth reading right away. */
function facts(summary: RunSummary): LabelValue[] {
  const items: LabelValue[] = [];
  if (summary.deployed) items.push({ label: "Network", value: NETWORKS[summary.deployed.cluster] ?? summary.deployed.cluster });
  if (summary.tests) items.push({ label: "Tests", value: `${summary.tests.passed} passed, ${summary.tests.failed} failed` });
  return items;
}

function details(summary: RunSummary): LabelValue[] {
  const items: LabelValue[] = [];
  const add = (label: string, value: string | undefined, kind?: LabelValue["kind"]): void => {
    if (value) items.push({ label, value, kind });
  };
  add("Files written", summary.filesWritten.length > 0 ? String(summary.filesWritten.length) : undefined);
  add("Build fixes", summary.fixRounds > 0 ? String(summary.fixRounds) : undefined);
  add("AI tokens used", summary.usage.tokens > 0 ? summary.usage.tokens.toLocaleString("en-US") : undefined);
  add("Time", duration(summary.durationMs));
  add("Deploy transaction", summary.deployed?.signature, "transaction");
  add("Registry entry", summary.registered?.entryAddress, "address");
  add("Registry transaction", summary.registered?.signature, "transaction");
  return items;
}

/** The first action is the main button: the next step on the path. */
function resultActions(summary: RunSummary): ActionButton[] {
  const actions: ActionButton[] = [];
  if (summary.deployed && !summary.registered && !summary.registryMissing) actions.push({ action: "register", label: "Add to the registry" });
  if (summary.outcome === "done" && !summary.deployed) actions.push({ action: "deploy", label: "Deploy" });
  if (summary.outcome === "done" && summary.programName) {
    actions.push({ action: "frontend", label: "Create a web app" }, { action: "change", label: "Change the program" });
  }
  if (summary.outcome === "cancelled" && !summary.deployed) actions.push(TRY_AGAIN);
  if (summary.deployed?.cluster === "devnet") actions.push({ action: "openExplorer", label: "Open in Solana Explorer" });
  actions.push({ action: "exportReceipt", label: "Save a report" });
  return actions;
}

export function resultMessage(summary: RunSummary): ResultMessage {
  return {
    type: "result",
    outcome: summary.outcome,
    text: summary.text,
    programName: summary.programName,
    address: summary.deployed?.programId,
    items: facts(summary),
    more: details(summary),
    actions: resultActions(summary),
  };
}

/** The request that the button "Ask the AI to fix it" sends. */
export function fixRequest(summary: RunSummary): string {
  return `Fix ${summary.programName ?? "my program"}. ${summary.text.slice(0, 800)}`;
}
