/**
 * Creates the web app for a built program: generate, show, write. Installing and starting it is a
 * separate step the user starts.
 * Boundary constraint: Zero vscode imports allowed.
 */

import type { LlmClient } from "../ai/types";
import type { BudgetsConfig } from "../core/config";
import { RunCancelledError } from "../core/errors";
import type { AppNetwork } from "../project/frontendTemplates";
import { BudgetTracker } from "./budget";
import { BudgetedClient } from "./budgetedClient";
import type { RunHost } from "./host";
import { DeclinedError } from "./runContext";
import { chooseProgram, writeShownFiles } from "./writeFlow";
import { frontendStage } from "./stages/frontend";

export interface FrontendRunInput {
  root: string;
  prompt: string;
  /** The program of the last run, when the text names none. */
  programName?: string;
  client: LlmClient;
  network: AppNetwork;
  host: RunHost;
  budgets: BudgetsConfig;
  signal?: AbortSignal;
}

/** Returns the written paths. Throws typed errors; DeclinedError when the user said no. */
export async function createFrontend(input: FrontendRunInput): Promise<string[]> {
  const { root, host, signal } = input;
  const now = (): number => Date.now();
  const client = new BudgetedClient(input.client, new BudgetTracker(input.budgets, { now, modelTimeOnly: true }), now);
  const programName = chooseProgram(root, input.prompt, input.programName);

  host.emit({ type: "step", step: "files", status: "running", text: `Writing a web app for ${programName}` });
  const files = await frontendStage({ client, workspaceRoot: root, programName, network: input.network, userPrompt: input.prompt, signal });
  if (files.length > 0) {
    const approved = await host.approve({ kind: "write", files }, signal);
    if (signal?.aborted) throw new RunCancelledError();
    if (!approved) throw new DeclinedError("You did not approve the files, so they were not written.");
    writeShownFiles(root, files);
  }
  const paths = files.map((file) => file.path);
  host.emit({ type: "filesWritten", paths });
  host.emit({ type: "step", step: "files", status: "done", text: `${paths.length} ${paths.length === 1 ? "file" : "files"} written to the folder app` });
  return paths;
}
