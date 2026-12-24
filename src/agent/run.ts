/**
 * One run, from the user's idea to a registered program. The same code serves the chat panel, the
 * commands and the end-to-end check. Every write, every first execution of generated code, every
 * transaction and every override waits for the user's yes.
 * Boundary constraint: Zero vscode imports allowed.
 */

import { BudgetExhaustedError, classify, RunCancelledError, type SolanaPilotError } from "../core/errors";
import { redactString } from "../security/redact";
import { BudgetedClient } from "./budgetedClient";
import { BudgetTracker } from "./budget";
import { buildUntilItWorks } from "./buildFlow";
import { reviewProgram, runExistingTests, testProgram } from "./checkFlow";
import { deployAndRegister, registerDeployed } from "./deployFlow";
import type { RunEvent, RunHost, RunStep } from "./host";
import { createContext, DeclinedError, firstSentence, plural, type RunContext, type RunInput, type RunOutcome, type RunSummary } from "./runContext";
import { openExistingProgram, planAndWrite } from "./writeFlow";

/** Never throws: every ending is described in the summary. */
export async function runProgram(input: RunInput): Promise<RunSummary> {
  const now = input.now ?? (() => Date.now());
  const startedAt = now();
  const tracker = new BudgetTracker(input.budgets, { now, modelTimeOnly: true });
  const client = new BudgetedClient(input.client, tracker, now);
  const open = trackOpenStep(input.host);
  const context = createContext({ ...input, host: open.host }, client);

  let outcome: RunOutcome = "done";
  let text: string;
  let error: RunSummary["error"];
  let problem: SolanaPilotError | undefined;
  try {
    await runSteps(context);
    text = successText(context);
  } catch (err: unknown) {
    const failure = classify(err);
    const cancelled = failure instanceof RunCancelledError || input.signal?.aborted === true;
    outcome = cancelled ? "cancelled" : failure instanceof BudgetExhaustedError ? "budget_exhausted" : "failed";
    text = cancelled ? cancelledText(context, failure) : redactString(failure.userMessage);
    if (!cancelled) {
      problem = failure;
      error = { category: failure.category, message: text };
    }
    open.close(cancelled ? "cancelled" : "failed", firstSentence(text));
    if (!context.machine.isTerminal()) context.machine.transitionTo(cancelled ? "CANCELLED" : "FAILED");
  }

  const { state } = context;
  return {
    outcome,
    text,
    error,
    failure: problem,
    programName: state.programName || undefined,
    programId: state.programId || undefined,
    filesWritten: state.filesWritten,
    fixRounds: state.fixRounds,
    tests: state.tests,
    review: state.review,
    deployed: state.deployed,
    deployStarted: state.deployStarted,
    registered: state.registered,
    registryMissing: state.registryMissing,
    usage: tracker.getUsage(),
    durationMs: now() - startedAt,
  };
}

/** Remembers which step is running, so a failure is shown on the step where it happened. */
function trackOpenStep(host: RunHost): { host: RunHost; close: (status: "failed" | "cancelled", text: string) => void } {
  let open: RunStep | undefined;
  const emit = (event: RunEvent): void => {
    if (event.type === "step") open = event.status === "running" ? event.step : undefined;
    host.emit(event);
  };
  return {
    host: { approve: (request, signal) => host.approve(request, signal), emit },
    close: (status, text) => {
      if (open) emit({ type: "step", step: open, status, text });
    },
  };
}

async function runSteps(context: RunContext): Promise<void> {
  if (context.intent === "register") {
    await openExistingProgram(context);
    await registerDeployed(context);
    context.goTo("DONE");
    return;
  }
  if (context.intent === "deploy" || context.intent === "resume") await openExistingProgram(context);
  else await planAndWrite(context);

  await buildUntilItWorks(context);

  context.goTo("TEST");
  await (context.intent === "deploy" ? runExistingTests(context) : testProgram(context));
  context.goTo("REVIEW");
  await reviewProgram(context);
  context.goTo("AWAIT_DEPLOY_CONFIRM");
  await deployAndRegister(context);
  context.goTo("DONE");
}

function successText(context: RunContext): string {
  const { state } = context;
  const lines = [];
  if (state.registered) lines.push(`${state.programName} is on ${state.deployed?.cluster} and in the registry.`);
  else if (state.deployed) lines.push(`${state.programName} is on ${state.deployed.cluster}.`);
  else lines.push(`${state.programName} is ready in your folder. It is not deployed.`);
  if (state.note) lines.push(state.note);
  return lines.join(" ");
}

function cancelledText(context: RunContext, failure: Error): string {
  const { state } = context;
  const reason = failure instanceof DeclinedError ? failure.userMessage : "You stopped the run.";
  if (state.deployed) return `${reason} The program is deployed at ${state.deployed.programId}.`;
  if (state.deployStarted) return `${reason} The deploy had already started, so a part of it may be on the network.`;
  if (failure instanceof DeclinedError) return reason;
  return state.filesWritten.length > 0
    ? `${reason} ${plural(state.filesWritten.length, "file was", "files were")} already written and ${state.filesWritten.length === 1 ? "stays" : "stay"} in your folder.`
    : `${reason} Nothing was written.`;
}
