/**
 * Counts every model call against the run's budget.
 * Boundary constraint: Zero vscode imports allowed.
 */

import type { LlmClient, LlmRequest, LlmResult } from "../ai/types";
import type { ProviderId } from "../core/validation";
import type { BudgetTracker } from "./budget";

export class BudgetedClient implements LlmClient {
  constructor(
    private readonly inner: LlmClient,
    private readonly tracker: BudgetTracker,
    private readonly now: () => number,
  ) {}

  public get id(): ProviderId {
    return this.inner.id;
  }

  public async generate(request: LlmRequest): Promise<LlmResult> {
    this.tracker.recordCall();
    this.tracker.recordStep();
    const startedAt = this.now();
    try {
      const result = await this.inner.generate(request);
      this.tracker.recordTokens(result.usage, result.text);
      return result;
    } finally {
      this.tracker.recordModelTime(this.now() - startedAt);
    }
  }

  public healthCheck(signal?: AbortSignal): Promise<void> {
    return this.inner.healthCheck(signal);
  }
}
