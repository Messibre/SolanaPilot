import { callAI } from "../../aiClient";
import { RunCancelledError } from "../../core/errors";
import { getWorkspaceRoot } from "../../fileWriter";
import type { HistoryStore } from "../history";
import type { WebviewOutgoingMessage } from "../protocol";
import type { ChatMode } from "../types";
import { runAgentPipeline, type AgentRunDeps, type RunResult } from "./agentRun";
import { handleDeployRequest, isDeployRequest } from "./deploy";
import type { PreviewManager } from "./preview";
import { buildModePrompt, isWorkspaceChangeRequest } from "./prompts";

/** Everything one chat run needs from the panel. */
export interface ChatRunContext {
  history: HistoryStore;
  previewManager: PreviewManager;
  buildContext: () => Promise<string>;
  createNonce: () => string;
  send: (msg: WebviewOutgoingMessage) => void;
  /** Aborted by "Cancel run"; cancels the in-flight provider request. */
  signal?: AbortSignal;
  /** Builds the agent pipeline's model client, budgets and process runner for this run. */
  agentDeps: () => AgentRunDeps;
}

/**
 * Handles one ask/rerun message. Returns the run result for Agent-mode pipeline runs and for
 * cancelled replies; undefined means the panel derives the outcome from the messages it saw.
 */
export async function handleChatMessage(
  userMessage: string,
  mode: ChatMode,
  recordUserMessage: boolean,
  ctx: ChatRunContext,
): Promise<RunResult | undefined> {
  const { history, send: sendMessage } = ctx;
  const normalizedMessage = userMessage.trim();
  if (!normalizedMessage) {
    return undefined;
  }

  sendMessage({
    type: "thinking",
    text:
      mode === "agent" &&
        (isWorkspaceChangeRequest(normalizedMessage) ||
          isDeployRequest(normalizedMessage))
        ? "Agent mode is preparing a workspace action..."
        : "SolanaPilot is thinking...",
  });

  if (recordUserMessage) {
    history.push({
      role: "user",
      content: normalizedMessage,
      mode,
    });
  }

  if (
    mode === "ask" &&
    (isWorkspaceChangeRequest(normalizedMessage) ||
      isDeployRequest(normalizedMessage))
  ) {
    const explanation =
      "This request needs workspace changes or terminal actions. Ask mode stays read-only. Switch to Agent to let me write files or deploy, or choose Show Draft Here for a safe explanation-first response.";

    history.push({
      role: "assistant",
      content: explanation,
      mode,
    });

    sendMessage({
      type: "modeSuggestion",
      text: explanation,
      originalPrompt: normalizedMessage,
      mode: "ask",
    });
    return undefined;
  }

  if (mode === "agent" && isDeployRequest(normalizedMessage)) {
    await handleDeployRequest(normalizedMessage, history, sendMessage);
    return undefined;
  }

  if (mode === "agent" && isWorkspaceChangeRequest(normalizedMessage)) {
    return handleAgentWorkspaceAction(normalizedMessage, ctx);
  }

  return handleConversationalReply(normalizedMessage, mode, ctx);
}

async function handleConversationalReply(
  userMessage: string,
  mode: ChatMode,
  ctx: ChatRunContext,
): Promise<RunResult | undefined> {
  const { history, send: sendMessage } = ctx;
  try {
    const fullContext = await ctx.buildContext();
    const prompt = buildModePrompt(userMessage, mode);
    const aiResponse = await callAI(prompt, fullContext, false, ctx.signal);

    history.push({
      role: "assistant",
      content: aiResponse,
      mode,
    });

    sendMessage({
      type: "response",
      text: aiResponse,
      mode,
    });
  } catch (error) {
    if (error instanceof RunCancelledError) {
      return { outcome: "cancelled" };
    }
    const errorMessage =
      error instanceof Error
        ? error.message
        : "Failed to reach AI. Check your API key and network connection.";
    sendMessage({
      type: "error",
      text: errorMessage,
    });
  }
  return undefined;
}

async function handleAgentWorkspaceAction(
  userMessage: string,
  ctx: ChatRunContext,
): Promise<RunResult> {
  const workspaceRoot = getWorkspaceRoot();
  if (!workspaceRoot) {
    const errorMessage =
      "Open a workspace folder first so Agent mode has somewhere to write files.";
    ctx.history.push({ role: "assistant", content: errorMessage, mode: "agent" });
    ctx.send({ type: "error", text: errorMessage });
    return { outcome: "failed" };
  }

  return runAgentPipeline({
    userMessage,
    workspaceRoot,
    history: ctx.history,
    previewManager: ctx.previewManager,
    createNonce: ctx.createNonce,
    send: ctx.send,
    deps: { ...ctx.agentDeps(), signal: ctx.signal },
  });
}
