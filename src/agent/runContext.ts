/**
 * What one run is given, what it knows so far, and how its steps report and ask.
 * Boundary constraint: Zero vscode imports allowed.
 */

import type { LlmClient } from "../ai/types";
import type { BudgetsConfig } from "../core/config";
import { RunCancelledError, type SolanaPilotError } from "../core/errors";
import type { BudgetUsage } from "./budget";
import type { RunHost, RunServices, RunStep, StepStatus, TestReport } from "./host";
import { PipelineMachine, type PipelineStage } from "./pipeline";
import type { ReviewResult } from "./stages/review";

/** "resume" goes on with files that an earlier run wrote. */
export type RunIntent = "create" | "change" | "resume" | "deploy" | "register";
export type RunOutcome = "done" | "cancelled" | "failed" | "budget_exhausted";

export interface RunInput {
  root: string;
  prompt: string;
  intent: RunIntent;
  /** The existing program for "change" and "deploy". Found in the folder when there is only one. */
  programName?: string;
  client: LlmClient;
  services: RunServices;
  host: RunHost;
  budgets: BudgetsConfig;
  signal?: AbortSignal;
  now?: () => number;
}

export interface RunSummary {
  outcome: RunOutcome;
  /** What happened, for the user. */
  text: string;
  error?: { category: string; message: string };
  /** The typed error behind `error`, for choosing the next action. Not part of exported reports. */
  failure?: SolanaPilotError;
  programName?: string;
  programId?: string;
  filesWritten: string[];
  fixRounds: number;
  tests?: TestReport;
  review?: ReviewResult;
  deployed?: { programId: string; cluster: string; signature?: string };
  /** true once the deploy command ran. With `deployed` missing, nobody knows what reached the network. */
  deployStarted?: boolean;
  /** Without a signature the program was in the registry before this run. */
  registered?: { signature?: string; entryAddress: string };
  /** true when the network has no registry, so nothing can be registered there. */
  registryMissing?: boolean;
  usage: BudgetUsage;
  durationMs: number;
}

/** What a run has found out so far. Later steps read files from disk, not from here. */
export interface RunState {
  programName: string;
  programId: string;
  description: string;
  filesWritten: string[];
  fixRounds: number;
  tests?: TestReport;
  review?: ReviewResult;
  reviewMissing: boolean;
  deployed?: RunSummary["deployed"];
  deployStarted?: boolean;
  registered?: RunSummary["registered"];
  registryMissing?: boolean;
  /** Extra sentence for the end of the summary, such as why nothing was deployed. */
  note?: string;
}

/** The user said no to a step the run cannot continue without. */
export class DeclinedError extends RunCancelledError {}

export interface RunContext extends RunInput {
  state: RunState;
  machine: PipelineMachine;
  ask: (request: Parameters<RunHost["approve"]>[0]) => Promise<boolean>;
  step: (step: RunStep, status: StepStatus, text: string) => void;
  goTo: (stage: PipelineStage) => void;
}

const START_STAGE: Record<RunIntent, PipelineStage> = { create: "PLAN", change: "PLAN", resume: "BUILD", deploy: "BUILD", register: "DEPLOY" };

export function createContext(input: RunInput, client: LlmClient): RunContext {
  const machine = new PipelineMachine({
    initialStage: START_STAGE[input.intent],
    maxFixes: input.intent === "deploy" ? 0 : undefined,
  });
  const context: RunContext = {
    ...input,
    client,
    machine,
    state: { programName: "", programId: "", description: "", filesWritten: [], fixRounds: 0, reviewMissing: false },
    ask: async (request) => {
      throwIfCancelled(input.signal);
      const answer = await input.host.approve(request, input.signal);
      throwIfCancelled(input.signal);
      return answer;
    },
    step: (step, status, text) => input.host.emit({ type: "step", step, status, text }),
    goTo: (stage) => {
      throwIfCancelled(input.signal);
      machine.transitionTo(stage);
    },
  };
  return context;
}

function throwIfCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new RunCancelledError();
}

/** The part that says what happened. The rest of the message explains it. */
export function firstSentence(text: string): string {
  const end = text.search(/[.!?]\s/);
  return end === -1 ? text : text.slice(0, end + 1);
}

export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}
