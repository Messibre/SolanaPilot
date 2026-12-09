import type { ChatMode } from "../types";

export function isWorkspaceChangeRequest(userMessage: string): boolean {
  const text = userMessage.toLowerCase();
  const explanatoryLead = /^(what|why|how|when|where|who|is|are|do|does|did)\b/;
  if (explanatoryLead.test(text)) {
    return false;
  }

  const patterns = [
    /\bgenerate\b/,
    /\bcreate\b/,
    /\bwrite\b/,
    /\bscaffold\b/,
    /\bbuild\b.+\b(program|contract|frontend|test|app|dapp|project|tool)\b/,
    /\bfix\b/,
    /\bupdate\b/,
    /\bmodify\b/,
    /\bchange\b/,
    /\bimprove\b/,
    /\brefactor\b/,
    /\brewrite\b/,
    /\bedit\b/,
    /\badd\b.+\b(file|instruction|account|test)\b/,
    /\bimplement\b/,
  ];

  return patterns.some((pattern) => pattern.test(text));
}

export function buildModePrompt(userMessage: string, mode: ChatMode): string {
  if (mode === "ask") {
    return [
      "You are in Ask mode.",
      "Answer the user clearly and helpfully.",
      "Do not claim to have edited files or run commands.",
      "If the user asks for workspace changes, tell them Agent mode is required.",
      `User request: ${userMessage}`,
    ].join("\n");
  }

  return [
    "You are in Agent mode.",
    "For this message, respond conversationally and focus on reasoning, review, or planning unless a direct workspace action is being executed by the host.",
    "Do not claim to have edited files or run commands unless the host has actually done so.",
    `User request: ${userMessage}`,
  ].join("\n");
}
