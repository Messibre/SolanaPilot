/**
 * The panel's logic without VS Code: one run or answer at a time, questions to the user, and the
 * messages the page shows. panel.ts connects it to VS Code; tests drive it directly.
 */

import { randomUUID } from "node:crypto";
import { createFrontend } from "../agent/frontendRun";
import type { ApprovalRequest, RunEvent, RunHost, RunServices, RunStep } from "../agent/host";
import { runProgram } from "../agent/run";
import { DeclinedError, type RunIntent, type RunOutcome, type RunSummary } from "../agent/runContext";
import type { LlmClient } from "../ai/types";
import type { BudgetsConfig } from "../core/config";
import { ConfigError, RunCancelledError } from "../core/errors";
import type { AppNetwork } from "../project/frontendTemplates";
import { listPrograms, type FileChange } from "../project/project";
import type { WorkspaceContext } from "../workspace/context";
import { describeApproval, filesOf } from "./approvalView";
import { buildChatRequest } from "./conversation";
import type { HistoryStore } from "./history";
import { detectIntent, needsBuildMode } from "./intent";
import type { ChatMode, WebviewOutgoingMessage } from "./protocol";
import { errorMessage, fixRequest, resultMessage } from "./results";

export interface SessionDeps {
  send(message: WebviewOutgoingMessage): void;
  history: HistoryStore;
  /** The user's AI provider with fallback and retries. Throws when no key is saved. */
  getClient(): Promise<LlmClient>;
  /** Like getClient, but a missing key surfaces only when the AI is needed. */
  getOptionalClient(): Promise<LlmClient>;
  budgets(): BudgetsConfig;
  workspaceRoot(): string | undefined;
  buildContext(): WorkspaceContext;
  services(): RunServices;
  /** The network a web app talks to. */
  network(): AppNetwork;
  /** The one-time answer to "Run AI-written code on this computer?". */
  runCodeAccepted(): boolean;
  acceptRunCode(): Promise<void>;
  onSummary(summary: RunSummary): void;
  onEvent?(event: RunEvent): void;
}

interface PendingApproval {
  request: ApprovalRequest;
  resolve: (approved: boolean) => void;
}

/** The steps each kind of run can reach, so the page can say what comes next. */
const STEPS: Record<RunIntent | "frontend" | "talk", readonly RunStep[]> = {
  create: ["plan", "files", "build", "tests", "review", "deploy", "register"],
  change: ["plan", "files", "build", "tests", "review", "deploy", "register"],
  resume: ["build", "tests", "review", "deploy", "register"],
  deploy: ["build", "tests", "review", "deploy", "register"],
  register: ["register"],
  frontend: ["files"],
  talk: [],
};

export class ChatSession {
  private readonly pending = new Map<string, PendingApproval>();
  private abort: AbortController | undefined;
  /** The last request, for "Try again". */
  private repeat: (() => Promise<void>) | undefined;
  private lastSummary: RunSummary | undefined;

  constructor(private readonly deps: SessionDeps) {}

  public get isRunning(): boolean {
    return this.abort !== undefined;
  }

  /** Handles one message of the user. */
  public async ask(text: string, mode: ChatMode): Promise<void> {
    const message = text.trim();
    if (!message || !this.canStart()) return;
    if (mode === "ask") {
      if (needsBuildMode(message)) {
        this.deps.send({
          type: "notice",
          text: "Ask only answers questions. Switch to Build to write files, build or deploy.",
          actions: [{ action: "switchToBuild", label: "Switch to Build" }],
        });
        this.deps.send({ type: "runEnded", outcome: "done" });
        return;
      }
      return this.talk(message, mode);
    }
    const root = this.deps.workspaceRoot();
    const intent = detectIntent(message, root !== undefined && listPrograms(root).length > 0);
    if (intent === "talk") return this.talk(message, mode);
    if (intent === "frontend") return this.frontend(message);
    return this.build(message, intent);
  }

  /** A run started by a command. The panel shows `text` as if the user had typed it. */
  public async start(text: string, intent: RunIntent | "frontend"): Promise<void> {
    if (!this.canStart()) return;
    this.deps.send({ type: "userMessage", text, mode: "agent" });
    if (intent === "frontend") return this.frontend(text);
    return this.build(text, intent);
  }

  /** Sends the last request again, as a new message. */
  public async retry(): Promise<void> {
    if (!this.repeat || !this.canStart()) return;
    return this.repeat();
  }

  /** Asks the AI to repair the program whose build failed. */
  public async fixBuild(): Promise<void> {
    if (this.lastSummary) return this.start(fixRequest(this.lastSummary), "change");
  }

  public cancel(): void {
    this.abort?.abort();
  }

  public answer(id: string, approved: boolean): void {
    this.pending.get(id)?.resolve(approved);
  }

  public findChange(id: string, path: string): FileChange | undefined {
    const pending = this.pending.get(id);
    return pending && filesOf(pending.request).find((file) => file.path === path);
  }

  private canStart(): boolean {
    if (!this.isRunning) return true;
    this.deps.send({ type: "notice", text: "A run is still going. Wait for it or stop it first." });
    return false;
  }

  private async run(mode: ChatMode, kind: keyof typeof STEPS, work: (signal: AbortSignal) => Promise<RunOutcome>): Promise<void> {
    const abort = new AbortController();
    this.abort = abort;
    this.deps.send({ type: "runStarted", mode, steps: STEPS[kind] });
    let outcome: RunOutcome = "failed";
    try {
      outcome = await work(abort.signal);
    } catch (err: unknown) {
      if (abort.signal.aborted || err instanceof RunCancelledError) {
        outcome = "cancelled";
        this.finish(err instanceof DeclinedError ? err.userMessage : "Stopped.", mode);
      } else {
        this.deps.send(errorMessage(err));
      }
    } finally {
      this.abort = undefined;
      this.deps.send({ type: "runEnded", outcome });
    }
  }

  private finish(text: string, mode: ChatMode): void {
    this.deps.history.push({ role: "assistant", content: text, mode });
    this.deps.send({ type: "notice", text });
  }

  private talk(message: string, mode: ChatMode): Promise<void> {
    this.repeat = () => {
      this.deps.send({ type: "userMessage", text: message, mode });
      return this.talk(message, mode);
    };
    this.deps.history.push({ role: "user", content: message, mode });
    return this.run(mode, "talk", async (signal) => {
      const client = await this.deps.getClient();
      const context = this.deps.buildContext();
      if (context.blocked.length > 0) {
        this.deps.send({
          type: "notice",
          text: `Not sent to the AI, because the text in it tries to give the AI orders: ${context.blocked.join(", ")}`,
        });
      }
      const result = await client.generate(buildChatRequest(mode, this.deps.history, context, signal));
      if (signal.aborted) throw new RunCancelledError();
      this.deps.history.push({ role: "assistant", content: result.text, mode });
      this.deps.send({ type: "response", text: result.text });
      return "done";
    });
  }

  private build(message: string, intent: RunIntent): Promise<void> {
    this.repeat = () => this.start(message, intent);
    this.deps.history.push({ role: "user", content: message, mode: "agent" });
    return this.run("agent", intent, async (signal) => {
      const root = this.requireFolder();
      const client = await (intent === "deploy" || intent === "register" ? this.deps.getOptionalClient() : this.deps.getClient());
      const summary = await runProgram({
        root,
        prompt: message,
        intent,
        programName: this.lastSummary?.programName,
        client,
        services: this.deps.services(),
        host: this.createHost(),
        budgets: this.deps.budgets(),
        signal,
      });
      this.lastSummary = summary;
      // The files are written, so a second try goes on with them instead of asking the AI for new ones.
      if ((intent === "create" || intent === "change") && summary.filesWritten.length > 0) this.repeat = () => this.start(message, "resume");
      this.deps.onSummary(summary);
      this.deps.history.push({ role: "assistant", content: summary.text, mode: "agent" });
      this.deps.send(summary.failure ? errorMessage(summary.failure, summary) : resultMessage(summary));
      return summary.outcome;
    });
  }

  private frontend(message: string): Promise<void> {
    this.repeat = () => this.start(message, "frontend");
    this.deps.history.push({ role: "user", content: message, mode: "agent" });
    return this.run("agent", "frontend", async (signal) => {
      const root = this.requireFolder();
      await createFrontend({
        root,
        prompt: message,
        programName: this.lastSummary?.programName,
        client: await this.deps.getClient(),
        network: this.deps.network(),
        host: this.createHost(),
        budgets: this.deps.budgets(),
        signal,
      });
      const text = "The web app is in the folder app. Starting it opens a terminal and first downloads its npm packages.";
      this.deps.history.push({ role: "assistant", content: text, mode: "agent" });
      this.deps.send({ type: "result", outcome: "done", text, items: [], more: [], actions: [{ action: "startApp", label: "Start the web app" }] });
      return "done";
    });
  }

  private requireFolder(): string {
    const root = this.deps.workspaceRoot();
    if (!root) throw new ConfigError("Open a folder first. SolanaPilot writes your program there.");
    return root;
  }

  private createHost(): RunHost {
    return {
      approve: (request, signal) => this.requestApproval(request, signal),
      emit: (event) => {
        this.deps.onEvent?.(event);
        const message = toMessage(event);
        if (message) this.deps.send(message);
      },
    };
  }

  private async requestApproval(request: ApprovalRequest, signal?: AbortSignal): Promise<boolean> {
    if (request.kind === "runCode" && this.deps.runCodeAccepted()) return true;
    if (signal?.aborted) return false;
    const id = randomUUID();
    const approved = await new Promise<boolean>((resolve) => {
      signal?.addEventListener("abort", () => resolve(false), { once: true });
      this.pending.set(id, { request, resolve });
      this.deps.send(describeApproval(id, request));
    });
    this.pending.delete(id);
    this.deps.send({ type: "approvalClosed", id, approved });
    if (approved && request.kind === "runCode") await this.deps.acceptRunCode();
    return approved;
  }
}

function toMessage(event: RunEvent): WebviewOutgoingMessage | undefined {
  switch (event.type) {
    case "tests":
      return { type: "tests", tests: event.report.tests };
    case "filesWritten":
    case "deployed":
    case "registered":
      // The step text and the result at the end already say this.
      return undefined;
    default:
      return event;
  }
}
