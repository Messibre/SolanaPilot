import { BudgetTracker } from "../../agent/budget";
import type { PipelineStage } from "../../agent/pipeline";
import type { ReviewResult } from "../../agent/stages/review";
import { runPipeline, type PipelineRunnerResult } from "../../agent/stages/pipelineRunner";
import type { LlmClient, LlmRequest, LlmResult } from "../../ai/types";
import { BudgetExhaustedError } from "../../core/errors";
import type { BudgetsConfig } from "../../core/config";
import type { ProcessRunner } from "../../deploy/types";
import type { HistoryStore } from "../history";
import type { DisplayStage, RunOutcome, WebviewOutgoingMessage } from "../protocol";
import { shouldMentionDeployFollowUp } from "./deploy";
import type { PreviewManager } from "./preview";

/** What an Agent-mode pipeline run needs from its host (the chat panel, or a test). */
export interface AgentRunDeps {
  client: LlmClient;
  budgets: BudgetsConfig;
  /** Process runner for `cargo check`; defaults to the real execFile runner. */
  runner?: ProcessRunner;
  /** Aborted by "Cancel run": stops the in-flight model request. */
  signal?: AbortSignal;
  now?: () => number;
}

export interface AgentRunInput {
  userMessage: string;
  workspaceRoot: string;
  history: HistoryStore;
  previewManager: PreviewManager;
  createNonce: () => string;
  send: (msg: WebviewOutgoingMessage) => void;
  deps: AgentRunDeps;
}

const MAX_BUILD_LOG_CHARS = 50_000;

const DISPLAY_STAGE: Partial<Record<PipelineStage, DisplayStage>> = {
  PLAN: "PLAN",
  GENERATE: "GENERATE",
  VALIDATE: "GENERATE",
  WRITE: "GENERATE",
  BUILD: "BUILD",
  FIX: "FIX",
  TEST: "TEST",
  REVIEW: "REVIEW",
  DEPLOY: "DEPLOY",
  REGISTER: "REGISTER",
};

const STAGE_TEXT: Record<DisplayStage, string> = {
  PLAN: "Planning the program",
  GENERATE: "Generating program files",
  BUILD: "Running cargo check",
  FIX: "Fixing compiler errors",
  TEST: "Generating tests",
  REVIEW: "Reviewing for security issues",
  DEPLOY: "Deploying to devnet",
  REGISTER: "Registering the program",
};

/**
 * Counts every model call as one budget step and reports usage to the webview. Exceeding the
 * step, token or wall-clock budget throws BudgetExhaustedError (remembered for the run outcome).
 */
class BudgetedClient implements LlmClient {
  public readonly id: LlmClient["id"];
  public exhausted: BudgetExhaustedError | undefined;

  constructor(
    private readonly inner: LlmClient,
    private readonly tracker: BudgetTracker,
    private readonly onStep: (usedSteps: number) => void,
  ) {
    this.id = inner.id;
  }

  public async generate(req: LlmRequest): Promise<LlmResult> {
    this.track(() => this.tracker.recordStep());
    this.onStep(this.tracker.getUsage().steps);
    const result = await this.inner.generate(req);
    this.track(() => this.tracker.recordTokens(result.usage, result.text));
    return result;
  }

  public healthCheck(): Promise<void> {
    return this.inner.healthCheck();
  }

  private track(record: () => void): void {
    try {
      record();
    } catch (err: unknown) {
      if (err instanceof BudgetExhaustedError) this.exhausted = err;
      throw err;
    }
  }
}

/** Maps PipelineMachine transitions to webview pipelineStage events (running → completed/failed). */
function createStageReporter(send: (msg: WebviewOutgoingMessage) => void) {
  let current: DisplayStage | undefined;
  const emit = (stage: DisplayStage, status: "running" | "completed" | "failed", text: string) =>
    send({ type: "pipelineStage", stage, status, text });

  return (stage: PipelineStage): void => {
    const next = DISPLAY_STAGE[stage];
    if (next !== undefined) {
      if (next === current) return;
      if (current) emit(current, "completed", `${current} completed`);
      current = next;
      emit(next, "running", STAGE_TEXT[next]);
      return;
    }
    if (!current) return;
    if (stage === "FAILED" || stage === "CANCELLED") {
      emit(current, "failed", `${current} ${stage === "FAILED" ? "failed" : "cancelled"}`);
    } else {
      // AWAIT_DEPLOY_CONFIRM or DONE: the stage that led here finished.
      emit(current, "completed", `${current} completed`);
    }
    current = undefined;
  };
}

function findingsMessage(review: ReviewResult): WebviewOutgoingMessage {
  return {
    type: "reviewFindings",
    findings: review.findings.map((f) => ({
      severity: f.severity,
      title: `${f.location}: ${f.issue}`.slice(0, 500),
    })),
  };
}

function outcomeOf(result: PipelineRunnerResult, budgetExhausted: boolean): RunOutcome {
  if (result.ok) return "done";
  if (result.finalStage === "CANCELLED") return "cancelled";
  return budgetExhausted ? "budget_exhausted" : "failed";
}

/** The run outcome plus the text for runEnded (set when the outcome needs an explanation). */
export interface RunResult {
  outcome: RunOutcome;
  text?: string;
}

function filesWritten(result: PipelineRunnerResult): boolean {
  return result.machine.getHistory().some((t) => t.from === "WRITE");
}

function receiptMessage(
  result: PipelineRunnerResult,
  outcome: RunOutcome,
  tracker: BudgetTracker,
  budgets: BudgetsConfig,
  durationMs: number,
): WebviewOutgoingMessage {
  const usage = tracker.getUsage();
  const written = filesWritten(result);
  const items = [
    { label: "Outcome", value: outcome },
    { label: "Final stage", value: result.finalStage },
    { label: "Program", value: result.plan?.programName ?? "—" },
    { label: "Files written", value: written ? String(result.files?.length ?? 0) : "0" },
    { label: "Model calls", value: `${usage.steps} / ${budgets.maxSteps}` },
    { label: "Tokens", value: String(usage.tokens) },
    { label: "Fix rounds", value: String(result.buildFixRounds ?? 0) },
    { label: "Review findings", value: String(result.review?.findings.length ?? 0) },
    { label: "Duration", value: `${(durationMs / 1000).toFixed(1)} s` },
  ];
  if (result.error) items.push({ label: "Reason", value: result.error.slice(0, 500) });
  return { type: "receipt", items };
}

function summaryText(result: PipelineRunnerResult, userMessage: string): string {
  const files = result.files ?? [];
  const lines = [
    `Generated and wrote ${files.length} file(s) for ${result.plan?.programName ?? "the program"}.`,
    "",
    "Files written:",
    ...files.map((file) => `- ${file.path}`),
  ];
  const findings = result.review?.findings.length ?? 0;
  lines.push("", `Build passed. Security review: ${findings} finding(s).`);
  if (shouldMentionDeployFollowUp(userMessage)) {
    lines.push("", "If you want the devnet deploy next, ask me to deploy in Agent mode.");
  }
  return lines.join("\n");
}

/**
 * Runs an Agent-mode workspace request through the real pipeline (PLAN → GENERATE → preview →
 * WRITE → BUILD/FIX → TEST → REVIEW) and streams pipelineStage, budget, buildLog, reviewFindings
 * and receipt events to the webview. Deploy is never started here: it stays an explicit
 * "deploy" request. Returns the run outcome; never throws for pipeline failures.
 */
export async function runAgentPipeline(input: AgentRunInput): Promise<RunResult> {
  const { send, deps } = input;
  const now = deps.now ?? (() => Date.now());
  const startedAt = now();
  const tracker = new BudgetTracker(deps.budgets, { now });
  const maxSteps = deps.budgets.maxSteps;
  const client = new BudgetedClient(deps.client, tracker, (usedSteps) =>
    send({ type: "budget", usedSteps, maxSteps }),
  );
  let buildLog = "";

  send({ type: "budget", usedSteps: 0, maxSteps });
  const result = await runPipeline({
    workspaceRoot: input.workspaceRoot,
    client,
    userPrompt: input.userMessage,
    runner: deps.runner,
    signal: deps.signal,
    confirmDeploy: () => false,
    onTransition: createStageReporter(send),
    onBuildLog: (text) => {
      buildLog = `${buildLog}${buildLog ? "\n" : ""}${text}`.slice(-MAX_BUILD_LOG_CHARS);
      send({ type: "buildLog", text: buildLog });
    },
    onReview: (review) => send(findingsMessage(review)),
    approveWrite: (files) =>
      input.previewManager.requestWorkspacePreview(
        input.workspaceRoot,
        { summary: `Agent generated ${files.length} file(s). Review them and choose whether to write them.`, files },
        input.createNonce,
        send,
      ),
  });

  const outcome = outcomeOf(result, client.exhausted !== undefined);
  send(receiptMessage(result, outcome, tracker, deps.budgets, now() - startedAt));
  return reportResult(input, result, outcome);
}

/** Records the run in history and tells the user how it ended (budget exhaustion via runEnded). */
function reportResult(input: AgentRunInput, result: PipelineRunnerResult, outcome: RunOutcome): RunResult {
  const reason = result.error ?? "Agent mode failed to update the workspace.";
  let text: string;
  if (outcome === "done") {
    text = summaryText(result, input.userMessage);
  } else if (outcome === "cancelled") {
    text = filesWritten(result)
      ? "Agent mode run cancelled after the files were written."
      : "Agent mode preview cancelled before writing any files.";
  } else {
    text = reason;
  }
  input.history.push({ role: "assistant", content: text, mode: "agent" });
  if (outcome === "done" || outcome === "cancelled") {
    input.send({ type: "response", text, mode: "agent" });
  } else if (outcome === "failed") {
    input.send({ type: "error", text });
  }
  return outcome === "budget_exhausted" ? { outcome, text: reason } : { outcome };
}
