/** Works out what a message in Build mode asks for. */

import type { RunIntent } from "../agent/runContext";

export type ChatIntent = RunIntent | "frontend" | "talk";

const QUESTION = /^(what|why|how|when|where|who|which|is|are|do|does|did|explain|tell me|can i|should i)\b/;
const CREATE = /\b(create|generate|write|scaffold|make|build|implement|develop|start)\b/;
const NEW_THING = /\b(program|contract|smart contract|vault|escrow|counter|token|staking|voting|game|dapp|project)\b/;
/** "Change my_vault: add a second token" is about the existing program, whatever else it names. */
const CHANGE_FIRST = /^(please )?(change|fix|update)\b/;
const CHANGE = /\b(fix|update|modify|change|improve|refactor|rewrite|edit|add|remove|rename|extend)\b/;
const DEPLOY = /\b(deploy|redeploy|ship)\b/;
const REGISTER = /^(please )?(register|add .* to the registry)\b/;
const FRONTEND = /\b(frontend|front-end|front end|web ?app|react|website|ui)\b/;

export function detectIntent(message: string, hasPrograms: boolean): ChatIntent {
  const text = message.toLowerCase().trim();
  if (QUESTION.test(text)) return "talk";
  if (REGISTER.test(text) && hasPrograms) return "register";
  if (FRONTEND.test(text) && (CREATE.test(text) || CHANGE.test(text))) return "frontend";
  if (CHANGE_FIRST.test(text) && hasPrograms) return "change";
  // "Create a counter and deploy it" is a new program: a run offers to deploy at the end anyway.
  if (CREATE.test(text) && (NEW_THING.test(text) || !DEPLOY.test(text))) return "create";
  if (CHANGE.test(text)) return hasPrograms ? "change" : "create";
  if (DEPLOY.test(text)) return "deploy";
  // Build mode is for building, so "a tip jar for my stream" is an idea for a program.
  return "create";
}

/** For the command "Build a Program", which only asks for ideas: a new program, or a change to one. */
export function ideaIntent(message: string, hasPrograms: boolean): "create" | "change" {
  return hasPrograms && CHANGE_FIRST.test(message.toLowerCase().trim()) ? "change" : "create";
}

/** true when a message in Ask mode needs Build mode, because Ask never changes anything. */
export function needsBuildMode(message: string): boolean {
  const text = message.toLowerCase().trim();
  if (QUESTION.test(text)) return false;
  return DEPLOY.test(text) || REGISTER.test(text) || (CREATE.test(text) && (NEW_THING.test(text) || FRONTEND.test(text)));
}
